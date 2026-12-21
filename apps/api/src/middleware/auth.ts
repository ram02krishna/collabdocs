import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '@collabdocs/shared';
import type { ApiConfig } from '../config.js';
import { ACCESS_COOKIE_NAME, verifyAccessToken } from '../lib/tokens.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function createRequireAuth(config: Pick<ApiConfig, 'JWT_ACCESS_SECRET'>): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.get('authorization');
    const bearerToken =
      authHeader && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
    const token =
      typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : bearerToken;

    if (typeof token !== 'string' || token.length === 0) {
      next(AppError.unauthorized('Authentication required'));
      return;
    }

    try {
      const payload = await verifyAccessToken(token, config.JWT_ACCESS_SECRET);
      req.user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function getAuthUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw AppError.unauthorized('Authentication required');
  }
  return req.user;
}
