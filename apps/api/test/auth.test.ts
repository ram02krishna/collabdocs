import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import argon2 from 'argon2';
import { createLogger } from '@collabdocs/shared';
import type { Database } from '@collabdocs/db';
import { createApp } from '../src/app.js';
import { loadApiConfig } from '../src/config.js';
import { hashToken, signAccessToken } from '../src/lib/tokens.js';

const secret = 'test-secret-at-least-16-chars';
const config = loadApiConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/test',
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  WS_TICKET_SECRET: secret,
});

async function post(db: unknown, path: string, body: unknown, headers: Record<string, string>) {
  const app = createApp({
    db: db as Database,
    pingDb: async () => true,
    config,
    logger: createLogger({ service: 'test', level: 'silent' }),
  });
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'test', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    server.close();
  }
}

test('changing the password revokes every other session', async () => {
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'a@example.com',
    name: 'A',
    passwordHash: await argon2.hash('old-password'),
    emailVerifiedAt: new Date(),
    googleId: null,
    googleEmail: null,
    avatarUrl: null,
  };
  let revoked: { where: Record<string, unknown> } | undefined;
  const tx = {
    user: { findUnique: async () => user, update: async () => user },
    refreshToken: {
      updateMany: async (args: { where: Record<string, unknown> }) => {
        revoked = args;
        return { count: 1 };
      },
    },
  };
  const db = { ...tx, $transaction: async (run: (t: typeof tx) => unknown) => run(tx) };
  const token = await signAccessToken({ sub: user.id, email: user.email, name: 'A' }, secret);

  const res = await post(
    db,
    '/api/auth/change-password',
    { currentPassword: 'old-password', newPassword: 'new-password' },
    { cookie: `access_token=${token}; refresh_token=current` },
  );

  assert.equal(res.status, 200);
  assert.equal(revoked?.where.userId, user.id);
  assert.deepEqual(revoked?.where.NOT, { tokenHash: hashToken('current') });
});

test('forgot-password answers the same during a cooldown as for an unknown email', async () => {
  const known = {
    user: { findUnique: async () => ({ id: 'x', name: 'A', email: 'a@example.com' }) },
    emailOtp: { findFirst: async () => ({ id: 'o', createdAt: new Date() }) },
  };
  const unknown = { user: { findUnique: async () => null } };
  const body = { email: 'a@example.com' };

  const first = await post(known, '/api/auth/forgot-password', body, {});
  const second = await post(unknown, '/api/auth/forgot-password', body, {});

  assert.equal(first.status, 200);
  assert.deepEqual(first, second);
});
