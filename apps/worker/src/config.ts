import { z } from 'zod';
import { loadConfig } from '@collabdocs/shared';

export const workerConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().url(),
  /** Documents are embedded for AI search only when both of these are set. */
  AI_SERVICE_URL: z.string().url().optional(),
  AI_INTERNAL_SECRET: z.string().min(16).optional(),
  WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(30_000),
  COMPACTION_ROW_THRESHOLD: z.coerce.number().int().nonnegative().default(200),
  COMPACTION_AGE_MS: z.coerce
    .number()
    .int()
    .nonnegative()
    .default(10 * 60 * 1000),
  WORKER_METRICS_PORT: z.coerce.number().int().positive().default(9092),
});

export type WorkerConfig = z.infer<typeof workerConfigSchema>;

export function loadWorkerConfig(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  return loadConfig(workerConfigSchema, env);
}
