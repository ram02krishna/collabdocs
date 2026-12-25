import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createLogger } from '@collabdocs/shared';
import type { Database } from '@collabdocs/db';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config.js';
import { signAccessToken } from '../src/lib/tokens.js';

test('answers a question and ignores source numbers the model made up', async () => {
  const ai = createServer((req, res) => {
    const reply =
      req.url === '/embed-query'
        ? { embedding: Array(768).fill(0.1) }
        : { answer: 'Friday.', used_sources: [1, 2, 9] };
    res.end(JSON.stringify(reply));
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
  const chunk = { docId: '44444444-4444-4444-8444-444444444444', title: 'Plan', content: 'x' };
  const app = createApp({
    db: {
      $queryRaw: async (sql: TemplateStringsArray) =>
        sql.join('').includes('<=>') ? [chunk, chunk] : [], // no documents to refresh
    } as unknown as Database,
    pingDb: async () => true,
    config,
    logger: createLogger({ service: 'test', level: 'silent' }),
  });
  const server = app.listen(0);
  const token = await signAccessToken({ sub: 'u', email: 'a@b.co', name: 'A' }, secret);

  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ask`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-requested-with': 'test',
      },
      body: JSON.stringify({ question: 'When do we ship?' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), {
      answer: 'Friday.',
      sources: [{ docId: chunk.docId, title: 'Plan' }],
    });
  } finally {
    server.close();
    ai.close();
  }
});
