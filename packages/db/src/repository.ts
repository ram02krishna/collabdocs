import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type { Role } from '@collabdocs/shared';
import type { Database } from './client.js';
import { docPermissions, docSnapshots, docUpdates, documents, workspaceMembers } from './schema.js';

export interface DocStateResult {
  snapshot: Uint8Array | null;
  updates: Uint8Array[];
}

export interface DocStore {
  load(docId: string): Promise<{ snapshot?: Uint8Array; updates: Uint8Array[] }>;
  append(docId: string, update: Uint8Array, userId?: string): Promise<void>;
  touchUpdatedAt?: (docId: string) => Promise<void>;
}

/**
 * Resolves a user's effective role on a non-deleted document.
 * Explicit per-document permissions override workspace membership role.
 */
export async function getEffectiveRole(
  db: Database,
  userId: string,
  docId: string,
): Promise<Role | null> {
  const [doc] = await db
    .select({
      id: documents.id,
      workspaceId: documents.workspaceId,
      deletedAt: documents.deletedAt,
    })
    .from(documents)
    .where(eq(documents.id, docId))
    .limit(1);

  if (!doc || doc.deletedAt !== null) {
    return null;
  }

  const [docPerm] = await db
    .select({ role: docPermissions.role })
    .from(docPermissions)
    .where(and(eq(docPermissions.docId, docId), eq(docPermissions.userId, userId)))
    .limit(1);

  if (docPerm) {
    return docPerm.role;
  }

  const [wsMember] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(
      and(eq(workspaceMembers.workspaceId, doc.workspaceId), eq(workspaceMembers.userId, userId)),
    )
    .limit(1);

  return wsMember ? wsMember.role : null;
}

export async function appendUpdate(
  db: Database,
  docId: string,
  bytes: Uint8Array,
  userId?: string,
): Promise<bigint> {
  const [row] = await db
    .insert(docUpdates)
    .values({
      docId,
      update: bytes,
      originUser: userId ?? null,
    })
    .returning({ id: docUpdates.id });

  if (!row) {
    throw new Error(`Failed to append update for document ${docId}`);
  }
  return row.id;
}

/**
 * Loads the latest snapshot plus ALL remaining rows from doc_updates in id order.
 * Runs in a single repeatable-read transaction so snapshot + updates represent a consistent cut.
 */
export async function loadDocState(db: Database, docId: string): Promise<DocStateResult> {
  return db.transaction(
    async (tx) => {
      const [snapshotRow] = await tx
        .select({ state: docSnapshots.state })
        .from(docSnapshots)
        .where(eq(docSnapshots.docId, docId))
        .limit(1);

      const updateRows = await tx
        .select({ update: docUpdates.update })
        .from(docUpdates)
        .where(eq(docUpdates.docId, docId))
        .orderBy(asc(docUpdates.id));

      return {
        snapshot: snapshotRow ? snapshotRow.state : null,
        updates: updateRows.map((row) => row.update),
      };
    },
    { isolationLevel: 'repeatable read' },
  );
}

export async function countUpdates(db: Database, docId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(docUpdates)
    .where(eq(docUpdates.docId, docId));

  return Number(row?.total ?? 0);
}

/**
 * Deletes only the exact update row IDs that were merged during compaction.
 * Never deletes by ID range so late-committing lower-ID transactions are never lost.
 */
export async function deleteUpdatesByIds(
  db: Database,
  docId: string,
  ids: bigint[],
): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }

  const deleted = await db
    .delete(docUpdates)
    .where(and(eq(docUpdates.docId, docId), inArray(docUpdates.id, ids)))
    .returning({ id: docUpdates.id });

  return deleted.length;
}

export async function touchDocumentUpdatedAt(db: Database, docId: string): Promise<void> {
  await db
    .update(documents)
    .set({ updatedAt: new Date() })
    .where(and(eq(documents.id, docId), isNull(documents.deletedAt)));
}

export class PostgresDocStore implements DocStore {
  constructor(private readonly db: Database) {}

  async load(docId: string): Promise<{ snapshot?: Uint8Array; updates: Uint8Array[] }> {
    const state = await loadDocState(this.db, docId);
    return state.snapshot
      ? { snapshot: state.snapshot, updates: state.updates }
      : { updates: state.updates };
  }

  async append(docId: string, update: Uint8Array, userId?: string): Promise<void> {
    await appendUpdate(this.db, docId, update, userId);
  }

  async touchUpdatedAt(docId: string): Promise<void> {
    await touchDocumentUpdatedAt(this.db, docId);
  }
}
