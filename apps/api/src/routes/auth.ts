import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { Prisma, type Database } from '@collabdocs/db';
import { AppError } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { asyncHandler } from '../lib/asyncHandler.js';
import type { RateLimiter } from '../lib/rateLimit.js';
import {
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

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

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
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const { db, config, requireAuth, ipRateLimiter, emailRateLimiter } = deps;
  const router = Router();

  function enforceRateLimit(ip: string, email: string): void {
    const ipRes = ipRateLimiter.consume(`ip:${ip}`);
    if (!ipRes.allowed) {
      throw AppError.tooManyRequests('Too many authentication attempts from this IP');
    }
    const emailRes = emailRateLimiter.consume(`email:${email.toLowerCase()}`);
    if (!emailRes.allowed) {
      throw AppError.tooManyRequests('Too many authentication attempts for this email');
    }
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

  router.post(
    '/register',
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof registerSchema>;
      enforceRateLimit(req.ip ?? 'unknown', body.email);

      const existing = await db.user.findUnique({
        where: { email: body.email },
        select: { id: true },
      });

      if (existing) {
        throw AppError.conflict('An account with that email already exists');
      }

      const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });

      const createdUser = await db
        .$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: body.email,
              name: body.name,
              passwordHash,
            },
            select: { id: true, email: true, name: true },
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
        })
        .catch((err: unknown) => {
          // Two concurrent registrations can both pass the existence check above.
          if (isUniqueViolation(err)) {
            throw AppError.conflict('An account with that email already exists');
          }
          throw err;
        });

      const tokens = await issueSessionTokens(createdUser);
      setAuthCookies(res, config, tokens);
      res.status(201).json({ user: createdUser });
    }),
  );

  router.post(
    '/login',
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof loginSchema>;
      enforceRateLimit(req.ip ?? 'unknown', body.email);

      const user = await db.user.findUnique({
        where: { email: body.email },
        select: {
          id: true,
          email: true,
          name: true,
          passwordHash: true,
        },
      });

      if (!user) {
        await argon2.verify(await getDummyHash(), body.password).catch(() => false);
        throw AppError.unauthorized('Invalid email or password');
      }

      const valid = await argon2.verify(user.passwordHash, body.password);
      if (!valid) {
        throw AppError.unauthorized('Invalid email or password');
      }

      const publicUser = { id: user.id, email: user.email, name: user.name };
      const tokens = await issueSessionTokens(publicUser);
      setAuthCookies(res, config, tokens);
      res.status(200).json({ user: publicUser });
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
        select: { id: true, email: true, name: true },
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

      const accessToken = await signAccessToken(
        { sub: user.id, email: user.email, name: user.name },
        config.JWT_ACCESS_SECRET,
      );
      setAuthCookies(res, config, { accessToken, refreshToken: nextRefreshToken });
      res.status(200).json({ user });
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
      res.status(200).json({ user: getAuthUser(req) });
    }),
  );

  return router;
}
