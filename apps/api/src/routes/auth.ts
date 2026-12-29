import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { Prisma, type Database } from '@collabdocs/db';
import { AppError, type Logger } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import type { EmailService } from '../lib/email.js';
import type { VerifyGoogleCredentialFn } from '../lib/google.js';
import {
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_MINUTES,
  OTP_TTL_SECONDS,
  generateOtpCode,
  getResendCooldownRemainingSeconds,
  hashOtpCode,
  verifyOtpHash,
  type OtpPurpose,
} from '../lib/otp.js';
import type { RateLimiter } from '../lib/rateLimit.js';
import {
  ACCESS_COOKIE_NAME,
  ACCESS_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  REFRESH_TTL_SECONDS,
  clearAuthCookies,
  generateOpaqueToken,
  hashToken,
  setAuthCookies,
  signAccessToken,
} from '../lib/tokens.js';
import { getAuthUser } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(128),
});

const verifyRegisterSchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

const resendRegisterSchema = z.object({
  email: z.string().trim().email().max(254),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const googleAuthSchema = z.object({
  credential: z.string().min(1),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
});

const verifyResetOtpSchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
  newPassword: z.string().min(8).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z.string().min(8).max(128),
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

const registerPayloadSchema = z.object({
  name: z.string().min(1).max(100),
  passwordHash: z.string().min(1),
});

const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  passwordHash: true,
  emailVerifiedAt: true,
  googleId: true,
  googleEmail: true,
  avatarUrl: true,
} as const;

type SelectedUser = {
  id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  emailVerifiedAt: Date | null;
  googleId: string | null;
  googleEmail: string | null;
  avatarUrl: string | null;
};

export interface PublicUserDto {
  id: string;
  email: string;
  name: string;
  hasPassword: boolean;
  emailVerified: boolean;
  googleLinked: boolean;
  googleEmail: string | null;
  avatarUrl: string | null;
}

function toPublicUser(user: SelectedUser): PublicUserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    hasPassword: Boolean(user.passwordHash),
    emailVerified: user.emailVerifiedAt !== null,
    googleLinked: Boolean(user.googleId),
    googleEmail: user.googleEmail,
    avatarUrl: user.avatarUrl,
  };
}

function isUniqueViolation(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return true;
  }
  const code = (err as { code?: string } | null)?.code;
  const causeCode = (err as { cause?: { code?: string } } | null)?.cause?.code;
  return code === '23505' || code === 'P2002' || causeCode === '23505';
}

/** Verified against when the email is unknown so login timing does not reveal which accounts exist. */
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHashPromise ??= argon2.hash('collabdocs-dummy-password', { type: argon2.argon2id });
  return dummyHashPromise;
}

export interface AuthRouterDeps {
  db: Database;
  config: ApiConfig;
  requireAuth: RequestHandler;
  ipRateLimiter: RateLimiter;
  emailRateLimiter: RateLimiter;
  emailService: EmailService;
  verifyGoogleCredential: VerifyGoogleCredentialFn;
  logger: Logger;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const {
    db,
    config,
    requireAuth,
    ipRateLimiter,
    emailRateLimiter,
    emailService,
    verifyGoogleCredential,
    logger,
  } = deps;
  const router = Router();
  const otpSecret = config.OTP_SECRET ?? config.JWT_ACCESS_SECRET;

  function enforceRateLimit(ip: string, email?: string): void {
    const ipRes = ipRateLimiter.consume(`ip:${ip}`);
    if (!ipRes.allowed) {
      throw AppError.tooManyRequests('Too many authentication attempts from this IP');
    }
    if (email) {
      const emailRes = emailRateLimiter.consume(`email:${email.toLowerCase()}`);
      if (!emailRes.allowed) {
        throw AppError.tooManyRequests('Too many authentication attempts for this email');
      }
    }
  }

  function requireGoogleClientId(): string {
    const clientId = config.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new AppError(
        'Google Sign-In is not configured on the server. Please set GOOGLE_CLIENT_ID.',
        { statusCode: 503, code: 'GOOGLE_AUTH_UNAVAILABLE' },
      );
    }
    return clientId;
  }

  async function issueSessionTokens(
    user: { id: string; email: string; name: string },
    familyId: string = randomUUID(),
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await signAccessToken(
      { sub: user.id, email: user.email, name: user.name },
      config.JWT_ACCESS_SECRET,
    );
    const refreshToken = generateOpaqueToken();
    const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

    await db.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt,
      },
    });

    return { accessToken, refreshToken };
  }

  async function createOtpRecord(params: {
    email: string;
    purpose: OtpPurpose;
    payload?: Prisma.InputJsonValue;
  }): Promise<{ id: string; code: string; expiresAt: Date }> {
    const normalizedEmail = params.email.trim().toLowerCase();
    const existing = await db.emailOtp.findFirst({
      where: { email: normalizedEmail, purpose: params.purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });

    if (existing) {
      const retryAfter = getResendCooldownRemainingSeconds(existing.createdAt);
      if (retryAfter > 0) {
        throw new AppError(
          `Please wait ${retryAfter} seconds before requesting another code.`,
          {
            statusCode: 429,
            code: 'OTP_COOLDOWN',
            details: { retryAfterSeconds: retryAfter },
          },
        );
      }
    }

    const code = generateOtpCode();
    const codeHash = hashOtpCode(normalizedEmail, params.purpose, code, otpSecret);
    const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);

    const created = await db.$transaction(async (tx) => {
      await tx.emailOtp.updateMany({
        where: { email: normalizedEmail, purpose: params.purpose, consumedAt: null },
        data: { consumedAt: new Date() },
      });

      return tx.emailOtp.create({
        data: {
          email: normalizedEmail,
          purpose: params.purpose,
          codeHash,
          payload: params.payload,
          attempts: 0,
          maxAttempts: OTP_MAX_ATTEMPTS,
          expiresAt,
        },
        select: { id: true },
      });
    });

    return { id: created.id, code, expiresAt };
  }

  async function validateOtpCode(params: {
    email: string;
    purpose: OtpPurpose;
    code: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const record = await db.emailOtp.findFirst({
      where: { email: normalizedEmail, purpose: params.purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw AppError.badRequest('Invalid or expired verification code. Please request a new one.');
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      await db.emailOtp.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      });
      throw AppError.badRequest('Verification code has expired. Please request a new one.');
    }

    if (record.attempts >= record.maxAttempts) {
      await db.emailOtp.update({
        where: { id: record.id },
        data: { consumedAt: new Date() },
      });
      throw AppError.tooManyRequests(
        'Too many invalid attempts. Please request a new verification code.',
      );
    }

    const valid = verifyOtpHash(record.codeHash, normalizedEmail, params.purpose, params.code, otpSecret);
    if (!valid) {
      const updated = await db.emailOtp.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true, maxAttempts: true },
      });
      const remaining = Math.max(0, updated.maxAttempts - updated.attempts);
      if (remaining === 0) {
        await db.emailOtp.update({
          where: { id: record.id },
          data: { consumedAt: new Date() },
        });
        throw AppError.tooManyRequests(
          'Too many invalid attempts. Please request a new verification code.',
        );
      }
      throw AppError.badRequest(
        `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      );
    }

    return record;
  }

  async function createUserWithDefaultWorkspace(
    tx: Prisma.TransactionClient,
    data: {
      email: string;
      name: string;
      passwordHash: string | null;
      emailVerifiedAt: Date | null;
      googleId?: string;
      googleEmail?: string;
      avatarUrl?: string;
    },
  ): Promise<SelectedUser> {
    const user = await tx.user.create({
      data: {
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        emailVerifiedAt: data.emailVerifiedAt,
        googleId: data.googleId,
        googleEmail: data.googleEmail,
        avatarUrl: data.avatarUrl,
      },
      select: publicUserSelect,
    });

    const ws = await tx.workspace.create({
      data: {
        name: `${user.name}'s Workspace`,
        ownerId: user.id,
      },
      select: { id: true },
    });

    await tx.workspaceMember.create({
      data: {
        workspaceId: ws.id,
        userId: user.id,
        role: 'owner',
      },
    });

    return user;
  }

  router.get('/config', (_req, res) => {
    const googleClientId = config.GOOGLE_CLIENT_ID?.trim() || null;
    res.status(200).json({
      googleEnabled: Boolean(googleClientId),
      googleClientId,
    });
  });

  router.post(
    '/register',
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof registerSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const existing = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });

      if (existing) {
        throw AppError.conflict('An account with that email already exists');
      }

      const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });
      const { id: otpId, code } = await createOtpRecord({
        email: normalizedEmail,
        purpose: 'register',
        payload: { name: body.name, passwordHash },
      });

      try {
        await emailService.sendRegistrationOtpEmail({
          to: normalizedEmail,
          name: body.name,
          code,
          expiresMinutes: OTP_TTL_MINUTES,
        });
      } catch (err) {
        await db.emailOtp.delete({ where: { id: otpId } }).catch(() => undefined);
        throw err;
      }

      res.status(200).json({
        ok: true,
        email: normalizedEmail,
        requiresOtp: true,
        expiresInSeconds: OTP_TTL_SECONDS,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      });
    }),
  );

  router.post(
    '/register/resend',
    validateBody(resendRegisterSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof resendRegisterSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const existingUser = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existingUser) {
        throw AppError.conflict('An account with that email already exists');
      }

      const lastOtp = await db.emailOtp.findFirst({
        where: { email: normalizedEmail, purpose: 'register' },
        orderBy: { createdAt: 'desc' },
        select: { id: true, payload: true, consumedAt: true, createdAt: true },
      });

      const parsedPayload = registerPayloadSchema.safeParse(lastOtp?.payload);
      if (!lastOtp || !parsedPayload.success) {
        throw AppError.badRequest(
          'No pending registration found for this email. Please submit the registration form again.',
        );
      }

      const retryAfter = getResendCooldownRemainingSeconds(lastOtp.createdAt);
      if (retryAfter > 0) {
        throw new AppError(
          `Please wait ${retryAfter} seconds before requesting another code.`,
          {
            statusCode: 429,
            code: 'OTP_COOLDOWN',
            details: { retryAfterSeconds: retryAfter },
          },
        );
      }

      const code = generateOtpCode();
      const codeHash = hashOtpCode(normalizedEmail, 'register', code, otpSecret);
      const expiresAt = new Date(Date.now() + OTP_TTL_SECONDS * 1000);

      const newOtp = await db.$transaction(async (tx) => {
        await tx.emailOtp.updateMany({
          where: { email: normalizedEmail, purpose: 'register', consumedAt: null },
          data: { consumedAt: new Date() },
        });
        return tx.emailOtp.create({
          data: {
            email: normalizedEmail,
            purpose: 'register',
            codeHash,
            payload: parsedPayload.data,
            attempts: 0,
            maxAttempts: OTP_MAX_ATTEMPTS,
            expiresAt,
          },
          select: { id: true },
        });
      });

      try {
        await emailService.sendRegistrationOtpEmail({
          to: normalizedEmail,
          name: parsedPayload.data.name,
          code,
          expiresMinutes: OTP_TTL_MINUTES,
        });
      } catch (err) {
        await db.emailOtp.delete({ where: { id: newOtp.id } }).catch(() => undefined);
        throw err;
      }

      res.status(200).json({
        ok: true,
        expiresInSeconds: OTP_TTL_SECONDS,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      });
    }),
  );

  router.post(
    '/register/verify',
    validateBody(verifyRegisterSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof verifyRegisterSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const otpRecord = await validateOtpCode({
        email: normalizedEmail,
        purpose: 'register',
        code: body.code,
      });

      const parsedPayload = registerPayloadSchema.safeParse(otpRecord.payload);
      if (!parsedPayload.success) {
        throw AppError.badRequest(
          'Registration session expired. Please submit the registration form again.',
        );
      }

      const createdUser = await db
        .$transaction(async (tx) => {
          const consumed = await tx.emailOtp.updateMany({
            where: { id: otpRecord.id, consumedAt: null },
            data: { consumedAt: new Date() },
          });
          if (consumed.count === 0) {
            throw AppError.badRequest('This verification code has already been used.');
          }

          return createUserWithDefaultWorkspace(tx, {
            email: normalizedEmail,
            name: parsedPayload.data.name,
            passwordHash: parsedPayload.data.passwordHash,
            emailVerifiedAt: new Date(),
          });
        })
        .catch((err: unknown) => {
          if (isUniqueViolation(err)) {
            throw AppError.conflict('An account with that email already exists');
          }
          throw err;
        });

      const publicUser = toPublicUser(createdUser);
      const tokens = await issueSessionTokens(publicUser);
      setAuthCookies(res, config, tokens);
      res.status(201).json({ user: publicUser, accessToken: tokens.accessToken });
    }),
  );

  router.post(
    '/login',
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof loginSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const user = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: publicUserSelect,
      });

      if (!user) {
        await argon2.verify(await getDummyHash(), body.password).catch(() => false);
        throw AppError.unauthorized('Invalid email or password');
      }

      if (!user.passwordHash) {
        throw AppError.unauthorized(
          'This account uses Google Sign-In. Please sign in with Google or use Forgot password to set a password.',
        );
      }

      const valid = await argon2.verify(user.passwordHash, body.password);
      if (!valid) {
        throw AppError.unauthorized('Invalid email or password');
      }

      const publicUser = toPublicUser(user);
      const tokens = await issueSessionTokens(publicUser);
      setAuthCookies(res, config, tokens);
      res.status(200).json({ user: publicUser, accessToken: tokens.accessToken });
    }),
  );

  router.post(
    '/google',
    validateBody(googleAuthSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof googleAuthSchema>;
      enforceRateLimit(req.ip ?? 'unknown');

      const clientId = requireGoogleClientId();
      const profile = await verifyGoogleCredential(body.credential, clientId);

      let user = await db.user.findUnique({
        where: { googleId: profile.sub },
        select: publicUserSelect,
      });

      if (!user) {
        const existingByEmail = await db.user.findUnique({
          where: { email: profile.email },
          select: publicUserSelect,
        });

        if (existingByEmail) {
          if (existingByEmail.googleId && existingByEmail.googleId !== profile.sub) {
            throw AppError.conflict(
              'This email is already connected to a different Google account.',
            );
          }

          user = await db.user.update({
            where: { id: existingByEmail.id },
            data: {
              googleId: profile.sub,
              googleEmail: profile.email,
              avatarUrl: existingByEmail.avatarUrl ?? profile.picture ?? null,
              emailVerifiedAt: existingByEmail.emailVerifiedAt ?? new Date(),
            },
            select: publicUserSelect,
          });
        } else {
          user = await db
            .$transaction(async (tx) =>
              createUserWithDefaultWorkspace(tx, {
                email: profile.email,
                name: profile.name,
                passwordHash: null,
                emailVerifiedAt: new Date(),
                googleId: profile.sub,
                googleEmail: profile.email,
                avatarUrl: profile.picture,
              }),
            )
            .catch((err: unknown) => {
              if (isUniqueViolation(err)) {
                throw AppError.conflict('Account conflict while signing in with Google. Please retry.');
              }
              throw err;
            });
        }
      }

      const publicUser = toPublicUser(user);
      const tokens = await issueSessionTokens(publicUser);
      setAuthCookies(res, config, tokens);
      res.status(200).json({ user: publicUser, accessToken: tokens.accessToken });
    }),
  );

  router.post(
    '/google/link',
    requireAuth,
    validateBody(googleAuthSchema),
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const body = req.body as z.infer<typeof googleAuthSchema>;
      enforceRateLimit(req.ip ?? 'unknown', authUser.email);

      const clientId = requireGoogleClientId();
      const profile = await verifyGoogleCredential(body.credential, clientId);

      const existingOwner = await db.user.findUnique({
        where: { googleId: profile.sub },
        select: { id: true },
      });

      if (existingOwner && existingOwner.id !== authUser.id) {
        throw AppError.conflict(
          'This Google account is already connected to another CollabDocs user.',
        );
      }

      const updated = await db.user.update({
        where: { id: authUser.id },
        data: {
          googleId: profile.sub,
          googleEmail: profile.email,
          avatarUrl: profile.picture ?? undefined,
          emailVerifiedAt: new Date(),
        },
        select: publicUserSelect,
      });

      res.status(200).json({ user: toPublicUser(updated) });
    }),
  );

  router.post(
    '/google/unlink',
    requireAuth,
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const user = await db.user.findUnique({
        where: { id: authUser.id },
        select: publicUserSelect,
      });

      if (!user) {
        throw AppError.notFound('Account not found');
      }

      if (!user.googleId) {
        throw AppError.badRequest('No Google account is currently connected.');
      }

      if (!user.passwordHash) {
        throw AppError.badRequest(
          'Please set a password before disconnecting your Google account so you do not lose access.',
        );
      }

      const updated = await db.user.update({
        where: { id: user.id },
        data: {
          googleId: null,
          googleEmail: null,
        },
        select: publicUserSelect,
      });

      res.status(200).json({ user: toPublicUser(updated) });
    }),
  );

  router.post(
    '/forgot-password',
    validateBody(forgotPasswordSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof forgotPasswordSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const user = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, name: true, email: true },
      });

      if (!user) {
        // Always return success to prevent email enumeration.
        res.status(200).json({
          ok: true,
          expiresInSeconds: OTP_TTL_SECONDS,
          cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        });
        return;
      }

      let otp: { id: string; code: string };
      try {
        otp = await createOtpRecord({ email: normalizedEmail, purpose: 'reset_password' });
      } catch (err) {
        if (!(err instanceof AppError && err.code === 'OTP_COOLDOWN')) throw err;
        // A cooldown only happens for real accounts, so answer exactly as for an unknown one.
        res.status(200).json({
          ok: true,
          expiresInSeconds: OTP_TTL_SECONDS,
          cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        });
        return;
      }
      const { id: otpId, code } = otp;

      try {
        await emailService.sendPasswordResetOtpEmail({
          to: normalizedEmail,
          name: user.name,
          code,
          expiresMinutes: OTP_TTL_MINUTES,
        });
      } catch (err) {
        await db.emailOtp.delete({ where: { id: otpId } }).catch(() => undefined);
        throw err;
      }

      res.status(200).json({
        ok: true,
        expiresInSeconds: OTP_TTL_SECONDS,
        cooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      });
    }),
  );

  router.post(
    '/forgot-password/verify',
    validateBody(verifyResetOtpSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof verifyResetOtpSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      await validateOtpCode({
        email: normalizedEmail,
        purpose: 'reset_password',
        code: body.code,
      });

      res.status(200).json({ ok: true, verified: true });
    }),
  );

  router.post(
    '/forgot-password/reset',
    validateBody(resetPasswordSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof resetPasswordSchema>;
      const normalizedEmail = body.email.toLowerCase();
      enforceRateLimit(req.ip ?? 'unknown', normalizedEmail);

      const otpRecord = await validateOtpCode({
        email: normalizedEmail,
        purpose: 'reset_password',
        code: body.code,
      });

      const user = await db.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, name: true, email: true, emailVerifiedAt: true },
      });

      if (!user) {
        throw AppError.badRequest('Invalid or expired verification code.');
      }

      const passwordHash = await argon2.hash(body.newPassword, { type: argon2.argon2id });

      await db.$transaction(async (tx) => {
        const consumed = await tx.emailOtp.updateMany({
          where: { id: otpRecord.id, consumedAt: null },
          data: { consumedAt: new Date() },
        });
        if (consumed.count === 0) {
          throw AppError.badRequest('This verification code has already been used.');
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash,
            emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          },
        });

        await tx.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });

      clearAuthCookies(res, config);

      // Confirmation email should not fail a completed password reset.
      emailService
        .sendPasswordResetConfirmationEmail({ to: user.email, name: user.name })
        .catch((err: unknown) => {
          logger.warn({ err, userId: user.id }, 'Failed to send password reset confirmation email');
        });

      res.status(200).json({ ok: true });
    }),
  );

  router.post(
    '/change-password',
    requireAuth,
    validateBody(changePasswordSchema),
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const body = req.body as z.infer<typeof changePasswordSchema>;
      enforceRateLimit(req.ip ?? 'unknown', authUser.email);

      const user = await db.user.findUnique({
        where: { id: authUser.id },
        select: publicUserSelect,
      });

      if (!user) {
        throw AppError.notFound('Account not found');
      }

      if (user.passwordHash) {
        if (!body.currentPassword) {
          throw AppError.badRequest('Current password is required.');
        }
        const valid = await argon2.verify(user.passwordHash, body.currentPassword);
        if (!valid) {
          throw AppError.unauthorized('Current password is incorrect.');
        }
        const same = await argon2.verify(user.passwordHash, body.newPassword);
        if (same) {
          throw AppError.badRequest('New password must be different from your current password.');
        }
      }

      const newHash = await argon2.hash(body.newPassword, { type: argon2.argon2id });
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const currentHash =
        typeof rawToken === 'string' && rawToken.length > 0 ? hashToken(rawToken) : null;
      const updated = await db.$transaction(async (tx) => {
        const saved = await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: newHash },
          select: publicUserSelect,
        });
        // Sign out every other session; the one making the change stays signed in.
        await tx.refreshToken.updateMany({
          where: {
            userId: user.id,
            revokedAt: null,
            ...(currentHash ? { NOT: { tokenHash: currentHash } } : {}),
          },
          data: { revokedAt: new Date() },
        });
        return saved;
      });

      emailService
        .sendPasswordResetConfirmationEmail({ to: updated.email, name: updated.name })
        .catch((err: unknown) => {
          logger.warn({ err, userId: updated.id }, 'Failed to send password change confirmation email');
        });

      res.status(200).json({ user: toPublicUser(updated) });
    }),
  );

  router.post(
    '/refresh',
    asyncHandler(async (req, res) => {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawToken !== 'string' || rawToken.length === 0) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Missing refresh token');
      }

      const tokenHash = hashToken(rawToken);
      const record = await db.refreshToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          familyId: true,
          expiresAt: true,
          revokedAt: true,
        },
      });

      if (!record) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Invalid refresh token');
      }

      if (record.revokedAt !== null) {
        // Reuse of a rotated/revoked token: revoke the entire token family.
        await db.refreshToken.updateMany({
          where: { familyId: record.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Refresh token reuse detected; session revoked');
      }

      if (record.expiresAt.getTime() <= Date.now()) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Refresh token expired');
      }

      const user = await db.user.findUnique({
        where: { id: record.userId },
        select: publicUserSelect,
      });

      if (!user) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('User not found');
      }

      const nextRefreshToken = generateOpaqueToken();
      const nextExpiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

      const rotated = await db.$transaction(async (tx) => {
        const revoked = await tx.refreshToken.updateMany({
          where: { id: record.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });

        if (revoked.count === 0) {
          // Concurrent reuse race: revoke entire family.
          await tx.refreshToken.updateMany({
            where: { familyId: record.familyId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          return false;
        }

        await tx.refreshToken.create({
          data: {
            userId: user.id,
            familyId: record.familyId,
            tokenHash: hashToken(nextRefreshToken),
            expiresAt: nextExpiresAt,
          },
        });
        return true;
      });

      if (!rotated) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Refresh token reuse detected; session revoked');
      }

      const publicUser = toPublicUser(user);
      const accessToken = await signAccessToken(
        { sub: publicUser.id, email: publicUser.email, name: publicUser.name },
        config.JWT_ACCESS_SECRET,
      );
      setAuthCookies(res, config, { accessToken, refreshToken: nextRefreshToken });
      res.status(200).json({ user: publicUser, accessToken });
    }),
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawToken === 'string' && rawToken.length > 0) {
        await db.refreshToken.updateMany({
          where: { tokenHash: hashToken(rawToken), revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      clearAuthCookies(res, config);
      res.status(204).send();
    }),
  );

  router.get(
    '/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const user = await db.user.findUnique({
        where: { id: authUser.id },
        select: publicUserSelect,
      });

      if (!user) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Account not found');
      }

      res.status(200).json({ user: toPublicUser(user) });
    }),
  );

  router.patch(
    '/me',
    requireAuth,
    validateBody(updateProfileSchema),
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const body = req.body as z.infer<typeof updateProfileSchema>;

      const updated = await db.user.update({
        where: { id: authUser.id },
        data: { name: body.name },
        select: publicUserSelect,
      });

      const publicUser = toPublicUser(updated);
      const accessToken = await signAccessToken(
        { sub: publicUser.id, email: publicUser.email, name: publicUser.name },
        config.JWT_ACCESS_SECRET,
      );
      const sameSite = config.COOKIE_SAME_SITE ?? 'lax';
      res.cookie(ACCESS_COOKIE_NAME, accessToken, {
        httpOnly: true,
        sameSite,
        secure: sameSite === 'none' ? true : config.NODE_ENV === 'production',
        path: '/',
        maxAge: ACCESS_TTL_SECONDS * 1000,
      });

      res.status(200).json({ user: publicUser, accessToken });
    }),
  );

  router.post(
    '/sessions/revoke-others',
    requireAuth,
    asyncHandler(async (req, res) => {
      const authUser = getAuthUser(req);
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const currentHash =
        typeof rawToken === 'string' && rawToken.length > 0 ? hashToken(rawToken) : null;

      const result = await db.refreshToken.updateMany({
        where: {
          userId: authUser.id,
          revokedAt: null,
          ...(currentHash ? { NOT: { tokenHash: currentHash } } : {}),
        },
        data: { revokedAt: new Date() },
      });

      res.status(200).json({ ok: true, revokedCount: result.count });
    }),
  );

  return router;
}
