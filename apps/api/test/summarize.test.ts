import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { requestSummary } from '../src/lib/ai.js';

test('sends the internal secret and maps the AI reply', async () => {
  let received: string | string[] | undefined;
  const server = createServer((req, res) => {
    received = req.headers['x-internal-secret'];
    res.end(JSON.stringify({ summary: 'Short.', key_points: ['One'] }));
  }).listen(0);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const result = await requestSummary({ url, secret: 'abc' }, { title: 't', text: 'x' });
    assert.deepEqual(result, { summary: 'Short.', keyPoints: ['One'] });
    assert.equal(received, 'abc');
  } finally {
    server.close();
  }
});
