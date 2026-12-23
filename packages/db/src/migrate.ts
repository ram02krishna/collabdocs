import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { createLogger, loadConfig } from '@collabdocs/shared';
import { loadDotEnv } from '@collabdocs/shared/env';
import { retryOnMigrationLock } from './migrationRetry.js';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SCHEMA_PATH = path.resolve(__dirname, '../prisma/schema.prisma');

export async function runMigrations(
  databaseUrl: string,
  schemaPath: string = DEFAULT_SCHEMA_PATH,
): Promise<void> {
  const prismaCli = require.resolve('prisma/build/index.js');
  const migrationsDir = path.join(path.dirname(schemaPath), 'migrations');
  const hasMigrations =
    fs.existsSync(migrationsDir) &&
    fs.readdirSync(migrationsDir, { withFileTypes: true }).some((entry) => entry.isDirectory());

  const args = hasMigrations
    ? [prismaCli, 'migrate', 'deploy', '--schema', schemaPath]
    : [prismaCli, 'db', 'push', '--skip-generate', '--schema', schemaPath];

  const logger = createLogger({ service: 'db-migrate' });
  await retryOnMigrationLock(
    () =>
      execFileAsync(process.execPath, args, {
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
        },
      }),
    logger,
  );
}

async function main(): Promise<void> {
  loadDotEnv();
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
