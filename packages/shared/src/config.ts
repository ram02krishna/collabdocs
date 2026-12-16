import type { z } from 'zod';
import { AppError } from './errors.js';

/**
 * Validates environment variables against a zod schema.
 * Keeps all process.env access centralized in one module.
 */
export function loadConfig<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  env: Record<string, string | undefined> = process.env,
): z.infer<TSchema> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new AppError(`Invalid configuration: ${formatted}`, {
      statusCode: 500,
      code: 'INVALID_CONFIG',
      details: result.error.flatten(),
    });
  }
  return result.data;
}
