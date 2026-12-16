import { randomUUID } from 'node:crypto';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { eq, sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  DEMO_USERS,
  DEMO_WORKSPACE_ID,
  appendUpdate,
  countUpdates,
  createDb,
  docVersions,
  documents,
  loadDocState,
  runMigrations,
  seedDatabase,
  type DbClient,
} from '@collabdocs/db';
import { compactDocument, findCompactionCandidates } from '../compactor.js';

describe('apps/worker compaction (Testcontainers + fast-check)', () => {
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

  it('fast-check: compaction never changes the resulting document state', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            clientIdx: fc.integer({ min: 0, max: 2 }),
            text: fc.string({ minLength: 1, maxLength: 12 }),
            compactNow: fc.boolean(),
          }),
          { minLength: 3, maxLength: 15 },
        ),
        async (ops) => {
          const docId = randomUUID();
          await dbClient.db.insert(documents).values({
            id: docId,
            workspaceId: DEMO_WORKSPACE_ID,
            title: 'Property Compaction Doc',
            type: 'doc',
            createdBy: DEMO_USERS[0].id,
          });

          const clients = [new Y.Doc(), new Y.Doc(), new Y.Doc()];
          const referenceDoc = new Y.Doc();

          for (const op of ops) {
            const client = clients[op.clientIdx]!;
            const frag = client.getXmlFragment('content');
            const p = new Y.XmlElement('paragraph');
            p.insert(0, [new Y.XmlText(op.text)]);
            const update = (() => {
              let captured: Uint8Array | null = null;
              const handler = (u: Uint8Array) => {
                captured = u;
              };
              client.on('update', handler);
              frag.insert(frag.length, [p]);
              client.off('update', handler);
              return captured!;
            })();

            Y.applyUpdate(referenceDoc, update);
            await appendUpdate(dbClient.db, docId, update, DEMO_USERS[0].id);

            if (op.compactNow) {
              await compactDocument(dbClient.db, docId);
            }
          }

          await compactDocument(dbClient.db, docId);

          const loaded = await loadDocState(dbClient.db, docId);
          const restoredDoc = new Y.Doc();
          if (loaded.snapshot) Y.applyUpdate(restoredDoc, loaded.snapshot);
          for (const u of loaded.updates) Y.applyUpdate(restoredDoc, u);

          expect(restoredDoc.getXmlFragment('content').toString()).toBe(
            referenceDoc.getXmlFragment('content').toString(),
          );
          expect(await countUpdates(dbClient.db, docId)).toBe(0);

          for (const c of clients) c.destroy();
          referenceDoc.destroy();
          restoredDoc.destroy();
        },
      ),
      { numRuns: 15 },
    );
  });

  it('preserves updates inserted concurrently while compaction is running (race test)', async () => {
    const docId = randomUUID();
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Race Test Doc',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    const d1 = new Y.Doc();
    d1.getText('content').insert(0, 'First ');
    await appendUpdate(dbClient.db, docId, Y.encodeStateAsUpdate(d1));

    const d2 = new Y.Doc();
    Y.applyUpdate(d2, Y.encodeStateAsUpdate(d1));
    d2.getText('content').insert(6, 'Second ');
    const u2 = Y.encodeStateAsUpdate(d2, Y.encodeStateVector(d1));

    const res = await compactDocument(dbClient.db, docId, {
      onBeforeDelete: async () => {
        // Concurrent writer inserts u2 while compaction transaction is mid-flight!
        await appendUpdate(dbClient.db, docId, u2, DEMO_USERS[1].id);
      },
    });

    expect(res.compacted).toBe(true);
    expect(res.rowsMerged).toBe(1);
    // u2 MUST NOT have been deleted!
    expect(await countUpdates(dbClient.db, docId)).toBe(1);

    const loaded = await loadDocState(dbClient.db, docId);
    const merged = new Y.Doc();
    if (loaded.snapshot) Y.applyUpdate(merged, loaded.snapshot);
    for (const u of loaded.updates) Y.applyUpdate(merged, u);

    expect(merged.getText('content').toString()).toBe('First Second ');

    d1.destroy();
    d2.destroy();
    merged.destroy();
  });

  it('creates auto-versions with cooldown and populates plain_text + tsvector search', async () => {
    const docId = randomUUID();
    await dbClient.db.insert(documents).values({
      id: docId,
      workspaceId: DEMO_WORKSPACE_ID,
      title: 'Searchable Architecture Spec',
      type: 'doc',
      createdBy: DEMO_USERS[0].id,
    });

    const doc = new Y.Doc();
    const frag = doc.getXmlFragment('content');
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [new Y.XmlText('Distributed CRDT compaction prevents unbounded log growth.')]);
    frag.insert(0, [p]);
    await appendUpdate(dbClient.db, docId, Y.encodeStateAsUpdate(doc));

    const candidates = await findCompactionCandidates(dbClient.db, {
      rowThreshold: 0,
      maxAgeMs: 1000,
    });
    expect(candidates).toContain(docId);

    const res1 = await compactDocument(dbClient.db, docId);
    expect(res1.compacted).toBe(true);
    expect(res1.autoVersionCreated).toBe(true);

    // Second edit inside 10 min cooldown updates snapshot & plain_text, but skips auto-version.
    const p2 = new Y.XmlElement('paragraph');
    p2.insert(0, [new Y.XmlText('Advisory locks avoid contention.')]);
    frag.insert(1, [p2]);
    await appendUpdate(dbClient.db, docId, Y.encodeStateAsUpdate(doc));

    const res2 = await compactDocument(dbClient.db, docId);
    expect(res2.autoVersionCreated).toBe(false);

    const versions = await dbClient.db
      .select()
      .from(docVersions)
      .where(eq(docVersions.docId, docId));
    expect(versions.length).toBe(1);

    const [docRow] = await dbClient.db
      .select({ plainText: documents.plainText })
      .from(documents)
      .where(eq(documents.id, docId));
    expect(docRow?.plainText).toContain('Distributed CRDT compaction');
    expect(docRow?.plainText).toContain('Advisory locks avoid contention.');

    const searchMatches = await dbClient.db
      .select({ id: documents.id })
      .from(documents)
      .where(
        sql`${documents.id} = ${docId} AND ${documents.search} @@ plainto_tsquery('english', 'compaction advisory')`,
      );
    expect(searchMatches.length).toBe(1);

    doc.destroy();
  });
});
