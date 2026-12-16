import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@collabdocs/shared';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Requires the X-Requested-With custom header on state-changing API requests
 * so cross-origin form submissions cannot forge authenticated mutations.
 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }

  const headerValue = req.get('x-requested-with');
  if (!headerValue || headerValue.trim().length === 0) {
    next(AppError.forbidden('Missing X-Requested-With header'));
    return;
  }

  next();
}
