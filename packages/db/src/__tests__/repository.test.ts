import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEMO_DOCUMENT_ID,
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  appendUpdate,
  countUpdates,
  createDb,
  deleteUpdatesByIds,
  docPermissions,
  docSnapshots,
  documents,
  getEffectiveRole,
  loadDocState,
  runMigrations,
  seedDatabase,
  users,
  type DbClient,
} from '../index.js';

describe('packages/db repository (Postgres Testcontainers)', () => {
  let container: StartedPostgreSqlContainer;
  let dbClient: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    const url = container.getConnectionUri();
    await runMigrations(url);
    await seedDatabase(url);
    dbClient = createDb(url);
  });

  afterAll(async () => {
    await dbClient?.close();
    await container?.stop();
  });

  it('applies migrations from an empty database and seeds idempotently', async () => {
    const extRows = await dbClient.sql<{ extname: string }[]>`
      SELECT extname FROM pg_extension WHERE extname IN ('citext', 'pgcrypto') ORDER BY extname
    `;
    expect(extRows.map((r) => r.extname)).toEqual(['citext', 'pgcrypto']);

    // Second seed run should succeed without duplicate errors.
    await seedDatabase(container.getConnectionUri());
    const allUsers = await dbClient.db.select().from(users);
    expect(allUsers.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces getEffectiveRole precedence: doc permission overrides workspace role, null when absent', async () => {
    const aliceId = DEMO_USERS[0].id;
    const bobId = DEMO_USERS[1].id;
    const strangerId = '55555555-5555-4555-8555-555555555555';
    const guestId = '66666666-6666-4666-8666-666666666666';

    await dbClient.db
      .insert(users)
      .values([
        {
          id: strangerId,
          email: 'stranger@collabdocs.dev',
          name: 'Stranger',
          passwordHash: 'unused',
        },
        {
          id: guestId,
          email: 'guest@collabdocs.dev',
          name: 'Guest',
          passwordHash: 'unused',
        },
      ])
      .onConflictDoNothing();

    // Bob is workspace editor with no doc override -> editor.
    expect(await getEffectiveRole(dbClient.db, bobId, DEMO_DOCUMENT_ID)).toBe('editor');
    // Alice is workspace owner -> owner.
    expect(await getEffectiveRole(dbClient.db, aliceId, DEMO_DOCUMENT_ID)).toBe('owner');
    // Stranger has neither workspace nor doc permission -> null.
    expect(await getEffectiveRole(dbClient.db, strangerId, DEMO_DOCUMENT_ID)).toBeNull();

    // Explicit doc permission overrides workspace role (downgrade Bob to viewer).
    await dbClient.db
      .insert(docPermissions)
      .values({ docId: DEMO_DOCUMENT_ID, userId: bobId, role: 'viewer' })
      .onConflictDoUpdate({
        target: [docPermissions.docId, docPermissions.userId],
        set: { role: 'viewer' },
      });
    expect(await getEffectiveRole(dbClient.db, bobId, DEMO_DOCUMENT_ID)).toBe('viewer');

    // Guest has doc permission only -> commenter.
    await dbClient.db
      .insert(docPermissions)
      .values({ docId: DEMO_DOCUMENT_ID, userId: guestId, role: 'commenter' })
      .onConflictDoNothing();
    expect(await getEffectiveRole(dbClient.db, guestId, DEMO_DOCUMENT_ID)).toBe('commenter');

    // Soft-deleted document returns null.
    const deletedDocId = '77777777-7777-4777-8777-777777777777';
    await dbClient.db.insert(documents).values({
      id: deletedDocId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Deleted doc',
      type: 'doc',
      createdBy: aliceId,
      deletedAt: new Date(),
    });
    expect(await getEffectiveRole(dbClient.db, aliceId, deletedDocId)).toBeNull();
  });

  it('loadDocState returns snapshot plus ALL remaining updates, and deleteUpdatesByIds removes only given ids', async () => {
    const docId = '88888888-8888-4888-8888-888888888888';
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Compaction Test Doc',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    const snapBytes = new Uint8Array([9, 8, 7]);
    const u1 = new Uint8Array([1, 1]);
    const u2 = new Uint8Array([2, 2]);
    const u3 = new Uint8Array([3, 3]);
    const u4 = new Uint8Array([4, 4]);

    const id1 = await appendUpdate(dbClient.db, docId, u1, DEMO_USERS[0].id);
    const id2 = await appendUpdate(dbClient.db, docId, u2, DEMO_USERS[0].id);

    await dbClient.db.insert(docSnapshots).values({
      docId,
      state: snapBytes,
      upToUpdateId: id2,
    });

    const id3 = await appendUpdate(dbClient.db, docId, u3, DEMO_USERS[1].id);
    const id4 = await appendUpdate(dbClient.db, docId, u4, DEMO_USERS[1].id);
    expect(id4).toBeGreaterThan(id3);

    expect(await countUpdates(dbClient.db, docId)).toBe(4);

    const stateBeforeDelete = await loadDocState(dbClient.db, docId);
    expect(stateBeforeDelete.snapshot).toEqual(snapBytes);
    expect(stateBeforeDelete.updates).toEqual([u1, u2, u3, u4]);

    // Delete only id1 and id3; id2 and id4 must remain (even though id2 <= upToUpdateId).
    const deletedCount = await deleteUpdatesByIds(dbClient.db, docId, [id1, id3]);
    expect(deletedCount).toBe(2);
    expect(await countUpdates(dbClient.db, docId)).toBe(2);

    const stateAfterDelete = await loadDocState(dbClient.db, docId);
    expect(stateAfterDelete.snapshot).toEqual(snapBytes);
    expect(stateAfterDelete.updates).toEqual([u2, u4]);

    // Verify tsvector index is queryable.
    await dbClient.db
      .update(documents)
      .set({
        plainText: 'CRDT compaction test',
        search: sql`to_tsvector('english', 'CRDT compaction test')`,
      })
      .where(eq(documents.id, docId));
  });
});
