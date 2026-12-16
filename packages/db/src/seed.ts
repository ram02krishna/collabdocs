import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createLogger, loadConfig } from '@collabdocs/shared';
import { createDb } from './client.js';
import { documents, users, workspaceMembers, workspaces } from './schema.js';

const __filename = fileURLToPath(import.meta.url);

export const DEMO_USERS = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'alice@collabdocs.dev',
    name: 'Alice Demo',
    password: 'Password123!',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'bob@collabdocs.dev',
    name: 'Bob Demo',
    password: 'Password123!',
  },
] as const;

export const DEMO_WORKSPACE_ID = '33333333-3333-4333-8333-333333333333';
export const DEMO_DOCUMENT_ID = '44444444-4444-4444-8444-444444444444';

export async function seedDatabase(databaseUrl: string): Promise<void> {
  const client = createDb(databaseUrl, { max: 1 });
  const { db } = client;

  try {
    for (const user of DEMO_USERS) {
      const passwordHash = await argon2.hash(user.password, { type: argon2.argon2id });
      await db
        .insert(users)
        .values({
          id: user.id,
          email: user.email,
          name: user.name,
          passwordHash,
        })
        .onConflictDoNothing();
    }

    const [existingWorkspace] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, DEMO_WORKSPACE_ID))
      .limit(1);

    if (!existingWorkspace) {
      await db
        .insert(workspaces)
        .values({
          id: DEMO_WORKSPACE_ID,
          name: 'Demo Workspace',
          ownerId: DEMO_USERS[0].id,
        })
        .onConflictDoNothing();
    }

    await db
      .insert(workspaceMembers)
      .values([
        {
          workspaceId: DEMO_WORKSPACE_ID,
          userId: DEMO_USERS[0].id,
          role: 'owner',
        },
        {
          workspaceId: DEMO_WORKSPACE_ID,
          userId: DEMO_USERS[1].id,
          role: 'editor',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(documents)
      .values({
        id: DEMO_DOCUMENT_ID,
        workspaceId: DEMO_WORKSPACE_ID,
        title: 'Welcome to CollabDocs',
        type: 'doc',
        createdBy: DEMO_USERS[0].id,
        plainText: 'Welcome to CollabDocs! Start collaborating in real time.',
      })
      .onConflictDoNothing();
  } finally {
    await client.close();
  }
}

async function main(): Promise<void> {
  const logger = createLogger({ service: 'db-seed' });
  const env = loadConfig(
    z.object({
      DATABASE_URL: z.string().url(),
    }),
  );
  logger.info('Seeding database...');
  await seedDatabase(env.DATABASE_URL);
  logger.info('Database seed complete.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err: unknown) => {
    const logger = createLogger({ service: 'db-seed' });
    logger.error({ err }, 'Database seed failed');
    process.exit(1);
  });
}
