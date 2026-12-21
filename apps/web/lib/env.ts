import { z } from 'zod';

const webEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  NEXT_PUBLIC_WS_URL: z.string().min(1).default('ws://localhost:4001/ws'),
  NEXT_PUBLIC_GOOGLE_CLIENT_ID: z.string().optional(),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

let cachedEnv: WebEnv | null = null;

export function getWebEnv(): WebEnv {
  if (cachedEnv) return cachedEnv;
  const parsed = webEnvSchema.parse({
    NEXT_PUBLIC_API_URL: (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(
      /\/+$/,
      '',
    ),
    NEXT_PUBLIC_WS_URL: (process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:4001/ws').replace(
      /\/+$/,
      '',
    ),
    NEXT_PUBLIC_GOOGLE_CLIENT_ID: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || undefined,
  });
  cachedEnv = parsed;
  return parsed;
}
