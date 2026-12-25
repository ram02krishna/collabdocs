import { z } from 'zod';
import { loadConfig } from '@collabdocs/shared';

export const apiConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  WEB_ORIGIN: z
    .string()
    .default('http://localhost:3000')
    .refine(
      (value) => {
        const parts = value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        return parts.length > 0 && parts.every((url) => z.string().url().safeParse(url).success);
      },
      { message: 'WEB_ORIGIN must be a valid URL or comma-separated list of URLs' },
    ),
  WS_PUBLIC_URL: z.string().default('ws://localhost:4001/ws'),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  WS_TICKET_SECRET: z.string().min(16),
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).default('lax'),
  OTP_SECRET: z.string().min(16).optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('CollabDocs <onboarding@resend.dev>'),
  REDIS_URL: z.string().optional(),
  GATEWAY_INTERNAL_URL: z.string().url().optional(),
  /** AI features are off unless both of these are set. */
  AI_SERVICE_URL: z.string().url().optional(),
  AI_INTERNAL_SECRET: z.string().min(16).optional(),
  /** Apply pending SQL migrations on startup (safe with multiple replicas). */
  AUTO_MIGRATE: z.enum(['true', 'false']).default('true'),
  S3_ENDPOINT: z.string().url().default('http://localhost:9000'),
  S3_PUBLIC_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('collabdocs-assets'),
  S3_ACCESS_KEY: z.string().default('minioadmin'),
  S3_SECRET_KEY: z.string().default('minioadmin'),
});

export type ApiConfig = z.infer<typeof apiConfigSchema>;

export function loadApiConfig(env: Record<string, string | undefined> = process.env): ApiConfig {
  return loadConfig(apiConfigSchema, env);
}
