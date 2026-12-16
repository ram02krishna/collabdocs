import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import { Counter, Histogram, type Registry } from 'prom-client';
import * as Y from 'yjs';
import {
  docSnapshots,
  docUpdates,
  docVersions,
  documents,
  refreshTokens,
  shareLinks,
  type Database,
} from '@collabdocs/db';
import { extractPlainTextFromYDoc, type Logger } from '@collabdocs/shared';

export interface CompactionMetrics {
  durationSeconds: Histogram<string>;
  rowsMerged: Counter<string>;
  bytesBefore: Counter<string>;
  bytesAfter: Counter<string>;
}

export function createCompactionMetrics(registry?: Registry): CompactionMetrics {
  const registers = registry ? [registry] : [];
  return {
    durationSeconds: new Histogram({
      name: 'collabdocs_worker_compaction_duration_seconds',
      help: 'Duration of per-document snapshot compaction in seconds',
      buckets: [0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers,
    }),
    rowsMerged: new Counter({
      name: 'collabdocs_worker_compaction_rows_merged_total',
      help: 'Total doc_updates rows merged by compaction',
      registers,
    }),
    bytesBefore: new Counter({
      name: 'collabdocs_worker_compaction_bytes_before_total',
      help: 'Total snapshot + update bytes before compaction',
      registers,
    }),
    bytesAfter: new Counter({
      name: 'collabdocs_worker_compaction_bytes_after_total',
      help: 'Total compacted snapshot bytes after compaction',
      registers,
    }),
  };
}

export interface FindCandidatesOptions {
  rowThreshold?: number;
  maxAgeMs?: number;
  now?: number;
}

export async function findCompactionCandidates(
  db: Database,
  options: FindCandidatesOptions = {},
): Promise<string[]> {
  const rowThreshold = options.rowThreshold ?? 200;
  const maxAgeMs = options.maxAgeMs ?? 10 * 60 * 1000;
  const now = options.now ?? Date.now();
  const cutoff = new Date(now - maxAgeMs).toISOString();

  const rows = await db
    .select({ docId: docUpdates.docId })
    .from(docUpdates)
    .groupBy(docUpdates.docId)
    .having(
      or(
        sql`count(*) > ${rowThreshold}`,
        sql`min(${docUpdates.createdAt}) < ${cutoff}::timestamptz`,
      ),
    );

  return rows.map((r) => r.docId);
}

export interface CompactDocumentResult {
  compacted: boolean;
  skippedLocked: boolean;
  rowsMerged: number;
  bytesBefore: number;
  bytesAfter: number;
  autoVersionCreated: boolean;
}

export async function compactDocument(
  db: Database,
  docId: string,
  options: {
    logger?: Logger;
    metrics?: CompactionMetrics;
    autoVersionCooldownMs?: number;
    maxAutoVersions?: number;
    onBeforeDelete?: () => Promise<void>;
  } = {},
): Promise<CompactDocumentResult> {
  const start = performance.now();
  const cooldownMs = options.autoVersionCooldownMs ?? 10 * 60 * 1000;
  const maxAutoVersions = options.maxAutoVersions ?? 50;

  const result = await db.transaction(async (tx) => {
    const lockRes = await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(hashtext(${docId})) AS acquired`,
    );
    const lockRow = (lockRes as unknown as Array<{ acquired: boolean }>)[0];
    if (!lockRow?.acquired) {
      return {
        compacted: false,
        skippedLocked: true,
        rowsMerged: 0,
        bytesBefore: 0,
        bytesAfter: 0,
        autoVersionCreated: false,
      };
    }

    const [snapshotRow] = await tx
      .select({ state: docSnapshots.state })
      .from(docSnapshots)
      .where(eq(docSnapshots.docId, docId))
      .limit(1);

    const updateRows = await tx
      .select({ id: docUpdates.id, update: docUpdates.update })
      .from(docUpdates)
      .where(eq(docUpdates.docId, docId))
      .orderBy(asc(docUpdates.id));

    if (updateRows.length === 0) {
      return {
        compacted: false,
        skippedLocked: false,
        rowsMerged: 0,
        bytesBefore: 0,
        bytesAfter: 0,
        autoVersionCreated: false,
      };
    }

    const ydoc = new Y.Doc();
    let bytesBefore = snapshotRow ? snapshotRow.state.byteLength : 0;
    try {
      if (snapshotRow) {
        Y.applyUpdate(ydoc, snapshotRow.state);
      }
      for (const row of updateRows) {
        bytesBefore += row.update.byteLength;
        Y.applyUpdate(ydoc, row.update);
      }

      const mergedState = Y.encodeStateAsUpdate(ydoc);
      const bytesAfter = mergedState.byteLength;
      const maxId = updateRows[updateRows.length - 1]!.id;
      const idsToDelete = updateRows.map((r) => r.id);

      await tx
        .insert(docSnapshots)
        .values({
          docId,
          state: mergedState,
          upToUpdateId: maxId,
        })
        .onConflictDoUpdate({
          target: docSnapshots.docId,
          set: {
            state: mergedState,
            upToUpdateId: maxId,
            createdAt: new Date(),
          },
        });

      // Hook for deterministic concurrency/race tests before deleting exact merged row IDs.
      if (options.onBeforeDelete) {
        await options.onBeforeDelete();
      }

      // Delete ONLY the exact update row IDs that were read and merged.
      await tx
        .delete(docUpdates)
        .where(and(eq(docUpdates.docId, docId), inArray(docUpdates.id, idsToDelete)));

      // Create an auto-version if content changed and no recent auto-version exists.
      let autoVersionCreated = false;
      const changed = !snapshotRow || Buffer.compare(snapshotRow.state, mergedState) !== 0;
      if (changed) {
        const recentCutoff = new Date(Date.now() - cooldownMs);
        const [recentCountRow] = await tx
          .select({ total: count() })
          .from(docVersions)
          .where(
            and(
              eq(docVersions.docId, docId),
              eq(docVersions.kind, 'auto'),
              gte(docVersions.createdAt, recentCutoff),
            ),
          );

        if (Number(recentCountRow?.total ?? 0) === 0) {
          await tx.insert(docVersions).values({
            docId,
            kind: 'auto',
            state: mergedState,
          });
          autoVersionCreated = true;

          // Keep only the newest N auto versions per document.
          const staleVersions = await tx
            .select({ id: docVersions.id })
            .from(docVersions)
            .where(and(eq(docVersions.docId, docId), eq(docVersions.kind, 'auto')))
            .orderBy(desc(docVersions.createdAt))
            .offset(maxAutoVersions);

          if (staleVersions.length > 0) {
            await tx.delete(docVersions).where(
              inArray(
                docVersions.id,
                staleVersions.map((v) => v.id),
              ),
            );
          }
        }
      }

      // Refresh plain_text and full-text search tsvector.
      const plainText = extractPlainTextFromYDoc(ydoc);
      await tx
        .update(documents)
        .set({
          plainText,
          search: sql`to_tsvector('english', coalesce(${documents.title}, '') || ' ' || ${plainText})`,
        })
        .where(eq(documents.id, docId));

      return {
        compacted: true,
        skippedLocked: false,
        rowsMerged: updateRows.length,
        bytesBefore,
        bytesAfter,
        autoVersionCreated,
      };
    } finally {
      ydoc.destroy();
    }
  });

  if (result.compacted) {
    const durationSec = (performance.now() - start) / 1000;
    options.metrics?.durationSeconds.observe(durationSec);
    options.metrics?.rowsMerged.inc(result.rowsMerged);
    options.metrics?.bytesBefore.inc(result.bytesBefore);
    options.metrics?.bytesAfter.inc(result.bytesAfter);
    options.logger?.info(
      {
        docId,
        rowsMerged: result.rowsMerged,
        bytesBefore: result.bytesBefore,
        bytesAfter: result.bytesAfter,
        autoVersionCreated: result.autoVersionCreated,
      },
      'Compacted document snapshot',
    );
  }

  return result;
}

export async function runCompactionPass(
  db: Database,
  options: FindCandidatesOptions & {
    logger?: Logger;
    metrics?: CompactionMetrics;
  } = {},
): Promise<{ candidates: number; compacted: number }> {
  const candidates = await findCompactionCandidates(db, options);
  let compacted = 0;
  for (const docId of candidates) {
    const res = await compactDocument(db, docId, options);
    if (res.compacted) {
      compacted += 1;
    }
  }
  return { candidates: candidates.length, compacted };
}

export async function cleanupExpiredTokensAndLinks(db: Database): Promise<void> {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  await db
    .delete(refreshTokens)
    .where(
      or(
        lt(refreshTokens.expiresAt, cutoff),
        and(isNotNull(refreshTokens.revokedAt), lt(refreshTokens.revokedAt, cutoff)),
      ),
    );
  await db
    .delete(shareLinks)
    .where(
      or(
        and(isNotNull(shareLinks.expiresAt), lt(shareLinks.expiresAt, cutoff)),
        and(isNotNull(shareLinks.revokedAt), lt(shareLinks.revokedAt, cutoff)),
      ),
    );
}
