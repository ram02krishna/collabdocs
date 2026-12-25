import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import * as Y from 'yjs';
import { createLogger, extractPlainTextFromYDoc } from '@collabdocs/shared';
import type { Database } from '@collabdocs/db';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config.js';
import { signAccessToken } from '../src/lib/tokens.js';

test('turns an uploaded PDF into a new document', async () => {
  const ai = createServer((_req, res) => {
    res.end(
      JSON.stringify({
        title: 'Spec',
        blocks: [
          { type: 'heading', text: 'Overview', items: [] },
          { type: 'bullets', text: '', items: ['One', 'Two'] },
        ],
      }),
    );
  }).listen(0);
  const secret = 'test-secret-at-least-16-chars';
  const config = loadApiConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/test',
    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    WS_TICKET_SECRET: secret,
    AI_INTERNAL_SECRET: secret,
    AI_SERVICE_URL: `http://127.0.0.1:${(ai.address() as AddressInfo).port}`,
  });
  let saved: Buffer | undefined;
  const tx = {
    document: { create: async () => ({ id: '44444444-4444-4444-8444-444444444444' }) },
    docUpdate: {
      create: async ({ data }: { data: { update: Buffer } }) => {
        saved = data.update;
      },
    },
  };
  const db = {
    workspaceMember: { findUnique: async () => ({ role: 'editor' }) },
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
    $executeRaw: async () => 1,
  };
  const app = createApp({
    db: db as unknown as Database,
    pingDb: async () => true,
    config,
    logger: createLogger({ service: 'test', level: 'silent' }),
  });
  const server = app.listen(0);
  const token = await signAccessToken({ sub: 'u', email: 'a@b.co', name: 'A' }, secret);

  try {
    const res = await fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}` +
        '/api/import/pdf?workspaceId=55555555-5555-4555-8555-555555555555',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/pdf',
          'x-requested-with': 'test',
        },
        body: '%PDF-1.7 test',
      },
    );
    assert.equal(res.status, 201);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, saved!);
    assert.match(extractPlainTextFromYDoc(doc), /Overview[\s\S]*One[\s\S]*Two/);
  } finally {
    server.close();
    ai.close();
  }
});
