import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError, type Logger } from '@collabdocs/shared';

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const requestId = req.id ? String(req.id) : undefined;

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error({ err, requestId }, err.message);
      } else {
        logger.warn({ code: err.code, statusCode: err.statusCode, requestId }, err.message);
      }
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
        requestId,
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: err.flatten(),
        },
        requestId,
      });
      return;
    }

    logger.error({ err, requestId }, 'Unhandled error');
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
      requestId,
    });
  };
}
