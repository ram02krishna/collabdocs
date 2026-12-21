import { z } from 'zod';
import { loadConfig } from '@collabdocs/shared';

export const gatewayConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().int().positive().optional(),
  GATEWAY_PORT: z.coerce.number().int().positive().default(4001),
  GATEWAY_BATCH_WINDOW_MS: z.coerce.number().int().positive().default(150),
  WS_TICKET_SECRET: z.string().min(16),
  DATABASE_URL: z.string().url().optional(),
  REDIS_URL: z.string().optional(),
});

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>;

export function loadGatewayConfig(
  env: Record<string, string | undefined> = process.env,
): GatewayConfig {
  return loadConfig(gatewayConfigSchema, env);
}
