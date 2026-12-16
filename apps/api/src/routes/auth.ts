import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { refreshTokens, users, workspaceMembers, workspaces, type Database } from '@collabdocs/db';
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

    await db.insert(refreshTokens).values({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt,
    });

    return { accessToken, refreshToken };
  }

  router.post(
    '/register',
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const body = req.body as z.infer<typeof registerSchema>;
      enforceRateLimit(req.ip ?? 'unknown', body.email);

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email))
        .limit(1);

      if (existing.length > 0) {
        throw AppError.conflict('An account with that email already exists');
      }

      const passwordHash = await argon2.hash(body.password, { type: argon2.argon2id });

      const createdUser = await db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            email: body.email,
            name: body.name,
            passwordHash,
          })
          .returning({ id: users.id, email: users.email, name: users.name });

        if (!user) {
          throw AppError.internal('Failed to create user');
        }

        const [ws] = await tx
          .insert(workspaces)
          .values({
            name: `${user.name}'s Workspace`,
            ownerId: user.id,
          })
          .returning({ id: workspaces.id });

        if (ws) {
          await tx.insert(workspaceMembers).values({
            workspaceId: ws.id,
            userId: user.id,
            role: 'owner',
          });
        }

        return user;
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

      const [user] = await db
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          passwordHash: users.passwordHash,
        })
        .from(users)
        .where(eq(users.email, body.email))
        .limit(1);

      if (!user) {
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
      const [record] = await db
        .select({
          id: refreshTokens.id,
          userId: refreshTokens.userId,
          familyId: refreshTokens.familyId,
          expiresAt: refreshTokens.expiresAt,
          revokedAt: refreshTokens.revokedAt,
        })
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1);

      if (!record) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Invalid refresh token');
      }

      if (record.revokedAt !== null) {
        // Reuse of a rotated/revoked token: revoke the entire token family.
        await db
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.familyId, record.familyId), isNull(refreshTokens.revokedAt)));
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Refresh token reuse detected; session revoked');
      }

      if (record.expiresAt.getTime() <= Date.now()) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('Refresh token expired');
      }

      const [user] = await db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(eq(users.id, record.userId))
        .limit(1);

      if (!user) {
        clearAuthCookies(res, config);
        throw AppError.unauthorized('User not found');
      }

      const nextRefreshToken = generateOpaqueToken();
      const nextExpiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000);

      const rotated = await db.transaction(async (tx) => {
        const [revokedRow] = await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.id, record.id), isNull(refreshTokens.revokedAt)))
          .returning({ id: refreshTokens.id });

        if (!revokedRow) {
          // Concurrent reuse race: revoke entire family.
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(
              and(eq(refreshTokens.familyId, record.familyId), isNull(refreshTokens.revokedAt)),
            );
          return false;
        }

        await tx.insert(refreshTokens).values({
          userId: user.id,
          familyId: record.familyId,
          tokenHash: hashToken(nextRefreshToken),
          expiresAt: nextExpiresAt,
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
        await db
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(
            and(eq(refreshTokens.tokenHash, hashToken(rawToken)), isNull(refreshTokens.revokedAt)),
          );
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
