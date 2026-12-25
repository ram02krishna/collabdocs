import type { Database } from './client.js';

export interface IndexCandidate {
  id: string;
  title: string;
  text: string;
  hash: string;
}

export interface FoundChunk {
  docId: string;
  title: string;
  content: string;
}

/** Documents whose title or text changed since they were last embedded. */
export function findDocsToIndex(db: Database, limit = 10): Promise<IndexCandidate[]> {
  // Random order, so a document that keeps failing cannot block the others.
  return db.$queryRaw<IndexCandidate[]>`
    SELECT d.id, d.title, d.plain_text AS text, md5(d.title || chr(10) || d.plain_text) AS hash
    FROM documents d
    LEFT JOIN doc_index i ON i.doc_id = d.id
    WHERE d.deleted_at IS NULL
      AND i.content_hash IS DISTINCT FROM md5(d.title || chr(10) || d.plain_text)
    ORDER BY random()
    LIMIT ${limit}
  `;
}

export async function replaceDocChunks(
  db: Database,
  docId: string,
  hash: string,
  chunks: Array<{ content: string; embedding: number[] }>,
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`DELETE FROM doc_chunks WHERE doc_id = ${docId}::uuid`;
    for (const [position, chunk] of chunks.entries()) {
      await tx.$executeRaw`
        INSERT INTO doc_chunks (doc_id, position, content, embedding)
        VALUES (${docId}::uuid, ${position}, ${chunk.content},
                ${JSON.stringify(chunk.embedding)}::vector)
      `;
    }
    await tx.$executeRaw`
      INSERT INTO doc_index (doc_id, content_hash) VALUES (${docId}::uuid, ${hash})
      ON CONFLICT (doc_id) DO UPDATE SET content_hash = EXCLUDED.content_hash, indexed_at = now()
    `;
  });
}

/**
 * The closest chunks by cosine distance, ONLY from documents this user can open. The permission
 * filter is part of the query, so private text never reaches the model.
 */
export function findSimilarChunks(
  db: Database,
  userId: string,
  embedding: number[],
  limit = 6,
): Promise<FoundChunk[]> {
  return db.$queryRaw<FoundChunk[]>`
    SELECT c.doc_id AS "docId", d.title, c.content
    FROM doc_chunks c
    JOIN documents d ON d.id = c.doc_id
    WHERE d.deleted_at IS NULL
      AND (
        EXISTS (SELECT 1 FROM doc_permissions dp
                WHERE dp.doc_id = d.id AND dp.user_id = ${userId}::uuid)
        OR EXISTS (SELECT 1 FROM workspace_members wm
                   WHERE wm.workspace_id = d.workspace_id AND wm.user_id = ${userId}::uuid)
      )
    ORDER BY c.embedding <=> ${JSON.stringify(embedding)}::vector
    LIMIT ${limit}
  `;
}

export interface RefreshCandidate {
  id: string;
  title: string;
  text: string;
  indexedHash: string | null;
}

/**
 * The user's documents that may be ahead of the index: those with edits the worker has not
 * compacted yet, and those whose stored text differs from what was indexed.
 */
export function findDocsToRefresh(db: Database, userId: string): Promise<RefreshCandidate[]> {
  return db.$queryRaw<RefreshCandidate[]>`
    SELECT d.id, d.title, d.plain_text AS text, i.content_hash AS "indexedHash"
    FROM documents d
    LEFT JOIN doc_index i ON i.doc_id = d.id
    WHERE d.deleted_at IS NULL
      AND (
        EXISTS (SELECT 1 FROM doc_permissions dp
                WHERE dp.doc_id = d.id AND dp.user_id = ${userId}::uuid)
        OR EXISTS (SELECT 1 FROM workspace_members wm
                   WHERE wm.workspace_id = d.workspace_id AND wm.user_id = ${userId}::uuid)
      )
      AND (
        EXISTS (SELECT 1 FROM doc_updates u WHERE u.doc_id = d.id)
        OR i.content_hash IS DISTINCT FROM md5(d.title || chr(10) || d.plain_text)
      )
    ORDER BY (SELECT max(u.id) FROM doc_updates u WHERE u.doc_id = d.id) DESC NULLS LAST
    LIMIT 50
  `;
}

/** Stores freshly extracted text, so the worker and keyword search agree with the AI index. */
export async function saveDocText(db: Database, docId: string, text: string): Promise<void> {
  await db.$executeRaw`
    UPDATE documents
    SET plain_text = ${text},
        search = to_tsvector('english', coalesce(title, '') || ' ' || ${text})
    WHERE id = ${docId}::uuid
  `;
}
