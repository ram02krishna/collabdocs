import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  WS_CLOSE_CODE,
  bestRole,
  canCommentRole,
  canEditRole,
  createLogger,
  hasAtLeastRole,
  loadConfig,
} from '../index.js';

describe('loadConfig', () => {
  it('parses valid environment variables', () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive(),
      HOST: z.string().min(1),
    });
    const config = loadConfig(schema, { PORT: '4000', HOST: 'localhost' });
    expect(config).toEqual({ PORT: 4000, HOST: 'localhost' });
  });

  it('throws AppError when environment variables are invalid', () => {
    const schema = z.object({
      DATABASE_URL: z.string().url(),
    });
    expect(() => loadConfig(schema, { DATABASE_URL: 'not-a-url' })).toThrow(AppError);
  });
});

describe('AppError', () => {
  it('sets HTTP status, close code, and error code', () => {
    const err = AppError.forbidden('Access denied');
    expect(err.statusCode).toBe(403);
    expect(err.wsCloseCode).toBe(WS_CLOSE_CODE.FORBIDDEN);
    expect(err.code).toBe('FORBIDDEN');
    expect(err.message).toBe('Access denied');
  });
});

describe('role helpers', () => {
  it('picks the higher-privilege role', () => {
    expect(bestRole('viewer', 'editor')).toBe('editor');
    expect(bestRole('owner', 'commenter')).toBe('owner');
    expect(bestRole(null, 'viewer')).toBe('viewer');
    expect(bestRole(null, null)).toBeNull();
  });

  it('checks permissions accurately', () => {
    expect(hasAtLeastRole('owner', 'editor')).toBe(true);
    expect(canEditRole('editor')).toBe(true);
    expect(canEditRole('commenter')).toBe(false);
    expect(canCommentRole('commenter')).toBe(true);
    expect(canCommentRole('viewer')).toBe(false);
  });
});

describe('createLogger', () => {
  it('creates a pino logger instance', () => {
    const logger = createLogger({ service: 'test', level: 'silent' });
    expect(typeof logger.info).toBe('function');
  });
});
