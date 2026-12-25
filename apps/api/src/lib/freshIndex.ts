import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import {
  findDocsToRefresh,
  loadDocState,
  replaceDocChunks,
  saveDocText,
  type Database,
} from '@collabdocs/db';
import { extractPlainTextFromYDoc } from '@collabdocs/shared';
import { requestDocumentChunks, type AiService } from './ai.js';

/** Most documents embedded during one question; the worker picks up any others. */
const MAX_DOCS_PER_QUESTION = 10;
/** Matches the request limit in apps/ai. */
const MAX_INDEX_CHARS = 100_000;

async function readLiveText(db: Database, docId: string): Promise<string> {
  const state = await loadDocState(db, docId);
  const doc = new Y.Doc();
  try {
    if (state.snapshot) Y.applyUpdate(doc, state.snapshot);
    for (const update of state.updates) Y.applyUpdate(doc, update);
    return extractPlainTextFromYDoc(doc);
  } finally {
    doc.destroy();
  }
}

/** Indexes the user's latest edits, so a question can use text typed seconds ago. */
export async function refreshIndex(db: Database, service: AiService, userId: string): Promise<void> {
  let embedded = 0;
  for (const doc of await findDocsToRefresh(db, userId)) {
    if (embedded >= MAX_DOCS_PER_QUESTION) break;
    const text = await readLiveText(db, doc.id);
    // Same as md5(title || chr(10) || plain_text) in Postgres.
    const hash = createHash('md5').update(`${doc.title}\n${text}`).digest('hex');
    if (hash === doc.indexedHash) continue;

    const input = text.trim().slice(0, MAX_INDEX_CHARS);
    const chunks = input
      ? await requestDocumentChunks(service, { title: doc.title, text: input })
      : [];
    if (text !== doc.text) await saveDocText(db, doc.id, text);
    await replaceDocChunks(db, doc.id, hash, chunks);
    embedded += 1;
  }
}
