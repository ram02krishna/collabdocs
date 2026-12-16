import { WS_CLOSE_CODE, type WsCloseCode } from './constants.js';

export interface AppErrorOptions {
  statusCode?: number;
  wsCloseCode?: WsCloseCode;
  code: string;
  details?: unknown;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly wsCloseCode?: WsCloseCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, options: AppErrorOptions) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.statusCode = options.statusCode ?? 500;
    this.wsCloseCode = options.wsCloseCode;
    this.code = options.code;
    this.details = options.details;
  }

  static badRequest(message: string, details?: unknown): AppError {
    return new AppError(message, { statusCode: 400, code: 'BAD_REQUEST', details });
  }

  static unauthorized(message = 'Unauthorized'): AppError {
    return new AppError(message, {
      statusCode: 401,
      wsCloseCode: WS_CLOSE_CODE.UNAUTHENTICATED,
      code: 'UNAUTHORIZED',
    });
  }

  static forbidden(message = 'Forbidden'): AppError {
    return new AppError(message, {
      statusCode: 403,
      wsCloseCode: WS_CLOSE_CODE.FORBIDDEN,
      code: 'FORBIDDEN',
    });
  }

  static notFound(message = 'Not found'): AppError {
    return new AppError(message, {
      statusCode: 404,
      wsCloseCode: WS_CLOSE_CODE.NOT_FOUND,
      code: 'NOT_FOUND',
    });
  }

  static conflict(message: string): AppError {
    return new AppError(message, { statusCode: 409, code: 'CONFLICT' });
  }

  static tooManyRequests(message = 'Too many requests'): AppError {
    return new AppError(message, {
      statusCode: 429,
      wsCloseCode: WS_CLOSE_CODE.RATE_LIMITED,
      code: 'RATE_LIMITED',
    });
  }

  static internal(message = 'Internal server error', cause?: unknown): AppError {
    return new AppError(message, {
      statusCode: 500,
      wsCloseCode: WS_CLOSE_CODE.INTERNAL_ERROR,
      code: 'INTERNAL_ERROR',
      cause,
    });
  }
}
