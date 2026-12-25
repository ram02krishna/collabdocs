import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { createLogger } from '@collabdocs/shared';
import { createErrorHandler } from '../src/middleware/errorHandler.js';

test('oversized and malformed bodies are client errors, not 500s', async () => {
  const app = express();
  app.post('/', express.json({ limit: '10b' }), (_req, res) => void res.end());
  app.use(createErrorHandler(createLogger({ service: 'test', level: 'silent' })));
  const server = app.listen(0);
  const send = async (body: string) =>
    (
      await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
    ).status;

  try {
    assert.equal(await send(JSON.stringify({ value: 'x'.repeat(50) })), 413);
    assert.equal(await send('{oops'), 400);
  } finally {
    server.close();
  }
});
