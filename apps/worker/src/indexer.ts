import { z } from 'zod';
import { findDocsToIndex, replaceDocChunks, type Database } from '@collabdocs/db';
import type { Logger } from '@collabdocs/shared';

/** Matches the request limit in apps/ai. */
const MAX_INDEX_CHARS = 100_000;

const replySchema = z.object({
  chunks: z.array(z.object({ content: z.string(), embedding: z.array(z.number()).length(768) })),
});

export async function runIndexPass(
  db: Database,
  service: { url: string; secret: string },
  logger: Logger,
): Promise<void> {
  for (const doc of await findDocsToIndex(db)) {
    try {
      const text = doc.text.trim().slice(0, MAX_INDEX_CHARS);
      let chunks: z.infer<typeof replySchema>['chunks'] = [];
      if (text) {
        const res = await fetch(`${service.url.replace(/\/+$/, '')}/embed-document`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-internal-secret': service.secret },
          body: JSON.stringify({ title: doc.title, text }),
          signal: AbortSignal.timeout(60_000),
        });
        // Rate limited: stop here and carry on at the next tick.
        if (res.status === 429) return;
        if (!res.ok) throw new Error(`AI service answered ${res.status}`);
        chunks = replySchema.parse(await res.json()).chunks;
      }
      await replaceDocChunks(db, doc.id, doc.hash, chunks);
      logger.info({ docId: doc.id, chunks: chunks.length }, 'Indexed document');
    } catch (err) {
      logger.warn({ err, docId: doc.id }, 'Failed to index document');
    }
  }
}
