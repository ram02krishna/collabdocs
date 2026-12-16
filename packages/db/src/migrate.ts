import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { z } from 'zod';
import { createLogger, loadConfig } from '@collabdocs/shared';
import { createDb } from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../drizzle');

export async function runMigrations(
  databaseUrl: string,
  migrationsFolder: string = DEFAULT_MIGRATIONS_DIR,
): Promise<void> {
  const client = createDb(databaseUrl, { max: 1 });
  try {
    await migrate(client.db, { migrationsFolder });
  } finally {
    await client.close();
  }
}

async function main(): Promise<void> {
  const logger = createLogger({ service: 'db-migrate' });
  const env = loadConfig(
    z.object({
      DATABASE_URL: z.string().url(),
    }),
  );
  logger.info('Applying database migrations...');
  await runMigrations(env.DATABASE_URL);
  logger.info('Database migrations applied successfully.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err: unknown) => {
    const logger = createLogger({ service: 'db-migrate' });
    logger.error({ err }, 'Database migration failed');
    process.exit(1);
  });
}
