import { resolveDocRole, type Role } from '@collabdocs/shared';
import { Prisma, type Database } from './client.js';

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
 * See `resolveDocRole` for how grants and workspace roles combine.
 */
export async function getEffectiveRole(
  db: Database,
  userId: string,
  docId: string,
): Promise<Role | null> {
  const doc = await db.document.findUnique({
    where: { id: docId },
    select: { id: true, workspaceId: true, deletedAt: true },
  });

  if (!doc || doc.deletedAt !== null) {
    return null;
  }

  const [docPerm, wsMember] = await Promise.all([
    db.docPermission.findUnique({
      where: { docId_userId: { docId, userId } },
      select: { role: true },
    }),
    db.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: doc.workspaceId, userId } },
      select: { role: true },
    }),
  ]);

  return resolveDocRole(docPerm?.role as Role | undefined, wsMember?.role as Role | undefined);
}

export async function appendUpdate(
  db: Database,
  docId: string,
  bytes: Uint8Array,
  userId?: string,
): Promise<bigint> {
  const row = await db.docUpdate.create({
    data: {
      docId,
      update: Buffer.from(bytes),
      originUser: userId ?? null,
    },
    select: { id: true },
  });

  return row.id;
}

/**
 * Loads the latest snapshot plus ALL remaining rows from doc_updates in id order.
 * Runs in a single repeatable-read transaction so snapshot + updates represent a consistent cut.
 */
export async function loadDocState(db: Database, docId: string): Promise<DocStateResult> {
  return db.$transaction(
    async (tx) => {
      const snapshotRow = await tx.docSnapshot.findUnique({
        where: { docId },
        select: { state: true },
      });

      const updateRows = await tx.docUpdate.findMany({
        where: { docId },
        select: { update: true },
        orderBy: { id: 'asc' },
      });

      return {
        snapshot: snapshotRow ? snapshotRow.state : null,
        updates: updateRows.map((row) => row.update),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}

export async function countUpdates(db: Database, docId: string): Promise<number> {
  return db.docUpdate.count({ where: { docId } });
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

  const deleted = await db.docUpdate.deleteMany({
    where: {
      docId,
      id: { in: ids },
    },
  });

  return deleted.count;
}

export async function touchDocumentUpdatedAt(db: Database, docId: string): Promise<void> {
  await db.document.updateMany({
    where: { id: docId, deletedAt: null },
    data: { updatedAt: new Date() },
  });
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
