import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import { AppError, roleSchema, type Role } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';

export const ACCESS_COOKIE_NAME = 'access_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
export const WS_TICKET_TTL_SECONDS = 60;

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
}

export interface WsTicketPayload {
  userId: string;
  docId: string;
  role: Role;
  jti: string;
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
): Promise<string> {
  return new SignJWT({ email: payload.email, name: payload.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(secretKey(secret));
}

export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret), { algorithms: ['HS256'] });
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.name !== 'string'
    ) {
      throw AppError.unauthorized('Invalid access token claims');
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.unauthorized('Invalid or expired access token');
  }
}

export async function signWsTicket(
  params: { userId: string; docId: string; role: Role },
  secret: string,
): Promise<{ ticket: string; jti: string }> {
  const jti = randomUUID();
  const ticket = await new SignJWT({
    userId: params.userId,
    docId: params.docId,
    role: params.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${WS_TICKET_TTL_SECONDS}s`)
    .sign(secretKey(secret));
  return { ticket, jti };
}

export async function verifyWsTicket(token: string, secret: string): Promise<WsTicketPayload> {
  const { payload } = await jwtVerify(token, secretKey(secret), { algorithms: ['HS256'] });
  const roleResult = roleSchema.safeParse(payload.role);
  if (
    typeof payload.userId !== 'string' ||
    typeof payload.docId !== 'string' ||
    typeof payload.jti !== 'string' ||
    !roleResult.success
  ) {
    throw AppError.unauthorized('Invalid WebSocket ticket');
  }
  return {
    userId: payload.userId,
    docId: payload.docId,
    role: roleResult.data,
    jti: payload.jti,
  };
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function setAuthCookies(
  res: Response,
  config: Pick<ApiConfig, 'NODE_ENV' | 'COOKIE_SAME_SITE' | 'COOKIE_DOMAIN'>,
  tokens: { accessToken: string; refreshToken: string },
): void {
  const sameSite = config.COOKIE_SAME_SITE;
  const secure = config.NODE_ENV === 'production' || sameSite === 'none';
  const domain = config.COOKIE_DOMAIN?.trim() || undefined;
  res.cookie(ACCESS_COOKIE_NAME, tokens.accessToken, {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
    maxAge: ACCESS_TTL_SECONDS * 1000,
    ...(domain ? { domain } : {}),
  });
  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
    maxAge: REFRESH_TTL_SECONDS * 1000,
    ...(domain ? { domain } : {}),
  });
}

export function clearAuthCookies(
  res: Response,
  config: Pick<ApiConfig, 'NODE_ENV' | 'COOKIE_SAME_SITE' | 'COOKIE_DOMAIN'>,
): void {
  const sameSite = config.COOKIE_SAME_SITE;
  const secure = config.NODE_ENV === 'production' || sameSite === 'none';
  const domain = config.COOKIE_DOMAIN?.trim() || undefined;
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
    ...(domain ? { domain } : {}),
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
    ...(domain ? { domain } : {}),
  });
}
