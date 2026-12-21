import { Counter, Histogram, type Registry } from 'prom-client';
import * as Y from 'yjs';
import type { Database } from '@collabdocs/db';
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
  const cutoff = new Date(now - maxAgeMs);

  const rows = await db.$queryRaw<Array<{ docId: string }>>`
    SELECT doc_id AS "docId"
    FROM doc_updates
    GROUP BY doc_id
    HAVING count(*) > ${rowThreshold} OR min(created_at) < ${cutoff}
  `;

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
  } = {},
): Promise<CompactDocumentResult> {
  const start = performance.now();
  const cooldownMs = options.autoVersionCooldownMs ?? 10 * 60 * 1000;
  const maxAutoVersions = options.maxAutoVersions ?? 50;

  const result = await db.$transaction(async (tx) => {
    const lockRes = await tx.$queryRaw<Array<{ acquired: boolean }>>`
      SELECT pg_try_advisory_xact_lock(hashtext(${docId})) AS acquired
    `;
    if (!lockRes[0]?.acquired) {
      return {
        compacted: false,
        skippedLocked: true,
        rowsMerged: 0,
        bytesBefore: 0,
        bytesAfter: 0,
        autoVersionCreated: false,
      };
    }

    const snapshotRow = await tx.docSnapshot.findUnique({
      where: { docId },
      select: { state: true },
    });

    const updateRows = await tx.docUpdate.findMany({
      where: { docId },
      select: { id: true, update: true },
      orderBy: { id: 'asc' },
    });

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
      const mergedBuffer = Buffer.from(mergedState);

      await tx.docSnapshot.upsert({
        where: { docId },
        create: {
          docId,
          state: mergedBuffer,
          upToUpdateId: maxId,
        },
        update: {
          state: mergedBuffer,
          upToUpdateId: maxId,
          createdAt: new Date(),
        },
      });

      // Delete ONLY the exact update row IDs that were read and merged.
      await tx.docUpdate.deleteMany({
        where: { docId, id: { in: idsToDelete } },
      });

      // Create an auto-version if content changed and no recent auto-version exists.
      let autoVersionCreated = false;
      const changed =
        !snapshotRow || Buffer.compare(Buffer.from(snapshotRow.state), mergedBuffer) !== 0;
      if (changed) {
        const recentCutoff = new Date(Date.now() - cooldownMs);
        const recentCount = await tx.docVersion.count({
          where: {
            docId,
            kind: 'auto',
            createdAt: { gte: recentCutoff },
          },
        });

        if (recentCount === 0) {
          await tx.docVersion.create({
            data: {
              docId,
              kind: 'auto',
              state: mergedBuffer,
            },
          });
          autoVersionCreated = true;

          // Keep only the newest N auto versions per document.
          const staleVersions = await tx.docVersion.findMany({
            where: { docId, kind: 'auto' },
            select: { id: true },
            orderBy: { createdAt: 'desc' },
            skip: maxAutoVersions,
          });

          if (staleVersions.length > 0) {
            await tx.docVersion.deleteMany({
              where: {
                id: { in: staleVersions.map((v) => v.id) },
              },
            });
          }
        }
      }

      // Refresh plain_text and full-text search tsvector.
      const plainText = extractPlainTextFromYDoc(ydoc);
      await tx.$executeRaw`
        UPDATE documents
        SET plain_text = ${plainText},
            search = to_tsvector('english', coalesce(title, '') || ' ' || ${plainText})
        WHERE id = ${docId}::uuid
      `;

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
    // Isolate failures: one corrupt/oversized document must not block compaction of every
    // document that sorts after it (and must not fail the whole pass on every future tick).
    try {
      const res = await compactDocument(db, docId, options);
      if (res.compacted) {
        compacted += 1;
      }
    } catch (err) {
      options.logger?.error({ err, docId }, 'Failed to compact document; skipping');
    }
  }
  return { candidates: candidates.length, compacted };
}

export async function cleanupExpiredTokensAndLinks(db: Database): Promise<void> {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const otpCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await db.refreshToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
    },
  });
  await db.shareLink.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
    },
  });
  await db.emailOtp.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: otpCutoff } }, { consumedAt: { lt: otpCutoff } }],
    },
  });
}
