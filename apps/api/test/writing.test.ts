import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createLogger } from '@collabdocs/shared';
import type { Database } from '@collabdocs/db';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config.js';
import { signAccessToken } from '../src/lib/tokens.js';

test('streams the rewrite to editors and refuses viewers', async () => {
  const ai = createServer((_req, res) => {
    res.write('Hello ');
    setTimeout(() => res.end('there.'), 20);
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
  let role = 'editor';
  const db = {
    document: { findUnique: async () => ({ workspaceId: 'w', deletedAt: null }) },
    docPermission: { findUnique: async () => ({ role }) },
    workspaceMember: { findUnique: async () => null },
  };
  const app = createApp({
    db: db as unknown as Database,
    pingDb: async () => true,
    config,
    logger: createLogger({ service: 'test', level: 'silent' }),
  });
  const server = app.listen(0);
  const token = await signAccessToken({ sub: 'u', email: 'a@b.co', name: 'A' }, secret);
  const send = () =>
    fetch(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}` +
        '/api/docs/44444444-4444-4444-8444-444444444444/rewrite',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'x-requested-with': 'test',
        },
        body: JSON.stringify({ text: 'hi', action: 'improve' }),
      },
    );

  try {
    const ok = await send();
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), 'Hello there.');
    role = 'viewer';
    assert.equal((await send()).status, 403);
  } finally {
    server.close();
    ai.close();
  }
});
