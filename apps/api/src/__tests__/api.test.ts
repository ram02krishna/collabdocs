import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createDb, documents, runMigrations, type DbClient } from '@collabdocs/db';
import { MemoryPubSub, controlChannel, createLogger, type Role } from '@collabdocs/shared';
import { createApp } from '../app.js';
import type { ApiConfig } from '../config.js';
import { FixedWindowRateLimiter } from '../lib/rateLimit.js';
import { verifyWsTicket } from '../lib/tokens.js';

const CSRF = { 'X-Requested-With': 'XMLHttpRequest' };

function extractCookie(setCookie: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const cookie of list) {
    const [pair] = cookie.split(';');
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    if (pair.slice(0, eqIdx).trim() === name) {
      return pair.slice(eqIdx + 1);
    }
  }
  return null;
}

describe('apps/api integration (Testcontainers + supertest)', () => {
  let container: StartedPostgreSqlContainer;
  let dbClient: DbClient;
  let config: ApiConfig;
  let pubsub: MemoryPubSub;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    const url = container.getConnectionUri();
    await runMigrations(url);
    dbClient = createDb(url);

    config = {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      API_PORT: 4000,
      DATABASE_URL: url,
      WEB_ORIGIN: 'http://localhost:3000',
      WS_PUBLIC_URL: 'ws://localhost:4001/ws',
      JWT_ACCESS_SECRET: 'test-access-secret-at-least-32-chars',
      JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-chars',
      WS_TICKET_SECRET: 'test-ws-ticket-secret-at-least-32-chars',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'collabdocs-assets',
      S3_ACCESS_KEY: 'minioadmin',
      S3_SECRET_KEY: 'minioadmin',
    };
    pubsub = new MemoryPubSub();
    app = createApp({
      db: dbClient.db,
      pingDb: dbClient.ping,
      config,
      logger: createLogger({ service: 'api-test', level: 'silent' }),
      pubsub,
      ipRateLimiter: new FixedWindowRateLimiter(100, 60_000),
      emailRateLimiter: new FixedWindowRateLimiter(50, 60_000),
    });
  });

  afterAll(async () => {
    await dbClient?.close();
    await container?.stop();
  });

  async function registerUser(email: string, name: string) {
    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/register')
      .set(CSRF)
      .send({ email, name, password: 'Password123!' });
    expect(res.status).toBe(201);
    return {
      agent,
      user: res.body.user as { id: string; email: string; name: string },
      cookies: res.headers['set-cookie'],
    };
  }

  it('serves healthz and readyz, and enforces CSRF header on state-changing routes', async () => {
    const health = await request(app).get('/healthz');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });

    const ready = await request(app).get('/readyz');
    expect(ready.status).toBe(200);
    expect(ready.body.postgres).toBe('up');

    const csrfFail = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@b.com', password: 'Password123!' });
    expect(csrfFail.status).toBe(403);
  });

  it('rotates refresh tokens and revokes the entire token family on reuse', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set(CSRF)
      .send({ email: 'rotation@collabdocs.dev', name: 'Rotation User', password: 'Password123!' });
    expect(res.status).toBe(201);

    const refresh1 = extractCookie(res.headers['set-cookie'], 'refresh_token');
    expect(refresh1).toBeTruthy();

    // First refresh succeeds and rotates token.
    const rot1 = await request(app)
      .post('/api/auth/refresh')
      .set(CSRF)
      .set('Cookie', [`refresh_token=${refresh1}`]);
    expect(rot1.status).toBe(200);
    const refresh2 = extractCookie(rot1.headers['set-cookie'], 'refresh_token');
    expect(refresh2).toBeTruthy();
    expect(refresh2).not.toBe(refresh1);

    // Replaying refresh1 triggers reuse detection and revokes the entire family (including refresh2).
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set(CSRF)
      .set('Cookie', [`refresh_token=${refresh1}`]);
    expect(replay.status).toBe(401);

    const afterReuse = await request(app)
      .post('/api/auth/refresh')
      .set(CSRF)
      .set('Cookie', [`refresh_token=${refresh2}`]);
    expect(afterReuse.status).toBe(401);
  });

  it('rate-limits repeated login attempts per email and IP', async () => {
    const limitedApp = createApp({
      db: dbClient.db,
      pingDb: dbClient.ping,
      config,
      logger: createLogger({ service: 'api-ratelimit-test', level: 'silent' }),
      ipRateLimiter: new FixedWindowRateLimiter(10, 60_000),
      emailRateLimiter: new FixedWindowRateLimiter(2, 60_000),
    });

    const email = 'ratelimit@collabdocs.dev';
    const r1 = await request(limitedApp)
      .post('/api/auth/login')
      .set(CSRF)
      .send({ email, password: 'wrong' });
    expect(r1.status).toBe(401);

    const r2 = await request(limitedApp)
      .post('/api/auth/login')
      .set(CSRF)
      .send({ email, password: 'wrong' });
    expect(r2.status).toBe(401);

    const r3 = await request(limitedApp)
      .post('/api/auth/login')
      .set(CSRF)
      .send({ email, password: 'wrong' });
    expect(r3.status).toBe(429);
  });

  it('enforces the full permission matrix (owner, editor, commenter, viewer, stranger) across every document route', async () => {
    const owner = await registerUser('owner-matrix@collabdocs.dev', 'Owner');
    const editor = await registerUser('editor-matrix@collabdocs.dev', 'Editor');
    const commenter = await registerUser('commenter-matrix@collabdocs.dev', 'Commenter');
    const viewer = await registerUser('viewer-matrix@collabdocs.dev', 'Viewer');
    const stranger = await registerUser('stranger-matrix@collabdocs.dev', 'Stranger');
    const target = await registerUser('target-matrix@collabdocs.dev', 'Target');

    const wsList = await owner.agent.get('/api/workspaces');
    expect(wsList.status).toBe(200);
    const workspaceId = wsList.body.workspaces[0].id as string;

    const createDoc = await owner.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Matrix Doc' });
    expect(createDoc.status).toBe(201);
    const docId = createDoc.body.document.id as string;

    // Grant per-doc roles to editor, commenter, viewer.
    for (const [actor, role] of [
      [editor.user.id, 'editor'],
      [commenter.user.id, 'commenter'],
      [viewer.user.id, 'viewer'],
    ] as const) {
      const grant = await owner.agent
        .post(`/api/docs/${docId}/permissions`)
        .set(CSRF)
        .send({ userId: actor, role });
      expect(grant.status).toBe(201);
    }

    const actors: Array<{
      name: string;
      role: Role | 'stranger';
      agent: ReturnType<typeof request.agent>;
    }> = [
      { name: 'owner', role: 'owner', agent: owner.agent },
      { name: 'editor', role: 'editor', agent: editor.agent },
      { name: 'commenter', role: 'commenter', agent: commenter.agent },
      { name: 'viewer', role: 'viewer', agent: viewer.agent },
      { name: 'stranger', role: 'stranger', agent: stranger.agent },
    ];

    // GET /api/docs/:id -> viewer+ allowed (200), stranger 403
    for (const a of actors) {
      const res = await a.agent.get(`/api/docs/${docId}`);
      expect(res.status, `${a.name} GET /api/docs/:id`).toBe(a.role === 'stranger' ? 403 : 200);
    }

    // PATCH /api/docs/:id -> editor+ allowed (200), commenter/viewer/stranger 403
    for (const a of actors) {
      const res = await a.agent
        .patch(`/api/docs/${docId}`)
        .set(CSRF)
        .send({ title: `Renamed by ${a.name}` });
      const expected = a.role === 'owner' || a.role === 'editor' ? 200 : 403;
      expect(res.status, `${a.name} PATCH /api/docs/:id`).toBe(expected);
    }

    // POST /api/docs/:id/ws-ticket -> viewer+ allowed (201), stranger 403
    for (const a of actors) {
      const res = await a.agent.post(`/api/docs/${docId}/ws-ticket`).set(CSRF);
      if (a.role === 'stranger') {
        expect(res.status).toBe(403);
      } else {
        expect(res.status).toBe(201);
        const verified = await verifyWsTicket(res.body.ticket, config.WS_TICKET_SECRET);
        expect(verified.docId).toBe(docId);
        expect(verified.role).toBe(a.role);
        expect(verified.jti).toBeTruthy();
      }
    }

    // Permissions & Share-links routes -> owner only
    for (const a of actors) {
      const getPerms = await a.agent.get(`/api/docs/${docId}/permissions`);
      expect(getPerms.status).toBe(a.role === 'owner' ? 200 : 403);

      const postPerms = await a.agent
        .post(`/api/docs/${docId}/permissions`)
        .set(CSRF)
        .send({ userId: target.user.id, role: 'viewer' });
      expect(postPerms.status).toBe(a.role === 'owner' ? 201 : 403);

      const patchPerms = await a.agent
        .patch(`/api/docs/${docId}/permissions/${target.user.id}`)
        .set(CSRF)
        .send({ role: 'editor' });
      expect(patchPerms.status).toBe(a.role === 'owner' ? 200 : 403);

      const delPerms = await a.agent
        .delete(`/api/docs/${docId}/permissions/${target.user.id}`)
        .set(CSRF);
      expect(delPerms.status).toBe(a.role === 'owner' ? 204 : 403);

      const getLinks = await a.agent.get(`/api/docs/${docId}/share-links`);
      expect(getLinks.status).toBe(a.role === 'owner' ? 200 : 403);

      const postLink = await a.agent
        .post(`/api/docs/${docId}/share-links`)
        .set(CSRF)
        .send({ role: 'viewer' });
      expect(postLink.status).toBe(a.role === 'owner' ? 201 : 403);
      if (a.role === 'owner') {
        const delLink = await a.agent
          .delete(`/api/docs/${docId}/share-links/${postLink.body.shareLink.id}`)
          .set(CSRF);
        expect(delLink.status).toBe(204);
      }
    }

    // DELETE & RESTORE -> owner only
    for (const a of actors) {
      if (a.role === 'owner') continue;
      const delRes = await a.agent.delete(`/api/docs/${docId}`).set(CSRF);
      expect(delRes.status).toBe(403);
    }

    const controlEvents: string[] = [];
    const unsub = await pubsub.subscribe(controlChannel(docId), (bytes) => {
      controlEvents.push(new TextDecoder().decode(bytes));
    });

    const ownerDel = await owner.agent.delete(`/api/docs/${docId}`).set(CSRF);
    expect(ownerDel.status).toBe(204);
    expect(controlEvents.some((e) => e.includes('doc_deleted'))).toBe(true);
    await unsub();

    // Non-owners cannot restore deleted doc
    const editorRestore = await editor.agent.post(`/api/docs/${docId}/restore`).set(CSRF);
    expect(editorRestore.status).toBe(403);

    const ownerRestore = await owner.agent.post(`/api/docs/${docId}/restore`).set(CSRF);
    expect(ownerRestore.status).toBe(200);
  });

  it('redeems share links to grant doc permissions and rejects revoked links', async () => {
    const owner = await registerUser('share-owner@collabdocs.dev', 'Share Owner');
    const redeemer = await registerUser('share-redeemer@collabdocs.dev', 'Share Redeemer');

    const wsRes = await owner.agent.get('/api/workspaces');
    const workspaceId = wsRes.body.workspaces[0].id as string;
    const docRes = await owner.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Shared Doc' });
    const docId = docRes.body.document.id as string;

    // Create editor share link
    const linkRes = await owner.agent
      .post(`/api/docs/${docId}/share-links`)
      .set(CSRF)
      .send({ role: 'editor', expiresInHours: 24 });
    expect(linkRes.status).toBe(201);
    const token = linkRes.body.token as string;
    const linkId = linkRes.body.shareLink.id as string;

    // Before redeeming, redeemer has no access
    const beforeGet = await redeemer.agent.get(`/api/docs/${docId}`);
    expect(beforeGet.status).toBe(403);

    // Redeem link
    const redeemRes = await redeemer.agent.post(`/api/share-links/${token}/redeem`).set(CSRF);
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body).toEqual({ docId, role: 'editor' });

    // Now redeemer can fetch doc and mint a ws-ticket
    const afterGet = await redeemer.agent.get(`/api/docs/${docId}`);
    expect(afterGet.status).toBe(200);
    expect(afterGet.body.role).toBe('editor');

    const ticketRes = await redeemer.agent.post(`/api/docs/${docId}/ws-ticket`).set(CSRF);
    expect(ticketRes.status).toBe(201);

    // Revoking link prevents subsequent redemption
    const revokeRes = await owner.agent
      .delete(`/api/docs/${docId}/share-links/${linkId}`)
      .set(CSRF);
    expect(revokeRes.status).toBe(204);

    const otherUser = await registerUser('share-late@collabdocs.dev', 'Late User');
    const lateRedeem = await otherUser.agent.post(`/api/share-links/${token}/redeem`).set(CSRF);
    expect(lateRedeem.status).toBe(404);
  });

  it('validates MIME, size, and permissions on POST /api/uploads/presign and resolves asset URLs', async () => {
    const owner = await registerUser('upload-owner@collabdocs.dev', 'Upload Owner');
    const viewer = await registerUser('upload-viewer@collabdocs.dev', 'Upload Viewer');

    const wsRes = await owner.agent.get('/api/workspaces');
    const workspaceId = wsRes.body.workspaces[0].id as string;
    const docRes = await owner.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Upload Doc' });
    const docId = docRes.body.document.id as string;

    await owner.agent
      .post(`/api/docs/${docId}/permissions`)
      .set(CSRF)
      .send({ userId: viewer.user.id, role: 'viewer' });

    // Invalid MIME type rejected
    const badMime = await owner.agent
      .post('/api/uploads/presign')
      .set(CSRF)
      .send({ docId, mime: 'image/svg+xml', sizeBytes: 1024 });
    expect(badMime.status).toBe(400);

    // Over 5 MB rejected
    const tooLarge = await owner.agent
      .post('/api/uploads/presign')
      .set(CSRF)
      .send({ docId, mime: 'image/png', sizeBytes: 6 * 1024 * 1024 });
    expect(tooLarge.status).toBe(400);

    // Viewer cannot presign upload
    const viewerPresign = await viewer.agent
      .post('/api/uploads/presign')
      .set(CSRF)
      .send({ docId, mime: 'image/png', sizeBytes: 1024 });
    expect(viewerPresign.status).toBe(403);

    // Owner succeeds and gets presigned PUT URL
    const okPresign = await owner.agent
      .post('/api/uploads/presign')
      .set(CSRF)
      .send({ docId, mime: 'image/png', sizeBytes: 2048 });
    expect(okPresign.status).toBe(201);
    expect(okPresign.body.objectKey).toContain(`docs/${docId}/`);
    expect(okPresign.body.uploadUrl).toContain('http://localhost:9000');

    // Viewer can resolve the uploaded asset URL
    const resolveRes = await viewer.agent.get(
      `/api/uploads/resolve?docId=${docId}&key=${encodeURIComponent(okPresign.body.objectKey)}`,
    );
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.url).toContain('http://localhost:9000');
  });

  it('allows commenter to create and resolve comments while denying viewer mutations', async () => {
    const owner = await registerUser('comment-owner@collabdocs.dev', 'Comment Owner');
    const commenter = await registerUser('comment-writer@collabdocs.dev', 'Comment Writer');
    const viewer = await registerUser('comment-viewer@collabdocs.dev', 'Comment Viewer');

    const wsRes = await owner.agent.get('/api/workspaces');
    const workspaceId = wsRes.body.workspaces[0].id as string;
    const docRes = await owner.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Comment Doc' });
    const docId = docRes.body.document.id as string;

    await owner.agent
      .post(`/api/docs/${docId}/permissions`)
      .set(CSRF)
      .send({ userId: commenter.user.id, role: 'commenter' });
    await owner.agent
      .post(`/api/docs/${docId}/permissions`)
      .set(CSRF)
      .send({ userId: viewer.user.id, role: 'viewer' });

    // Viewer cannot create comments
    const viewerCreate = await viewer.agent
      .post(`/api/docs/${docId}/comments`)
      .set(CSRF)
      .send({ body: 'Viewer should fail', anchor: { start: null, end: null } });
    expect(viewerCreate.status).toBe(403);

    // Commenter can create anchored comment and reply
    const createRes = await commenter.agent
      .post(`/api/docs/${docId}/comments`)
      .set(CSRF)
      .send({
        body: 'Commenter note',
        anchor: { start: 'AQID', end: 'BAUG', quote: 'target phrase' },
      });
    expect(createRes.status).toBe(201);
    const commentId = createRes.body.comment.id as string;
    expect(createRes.body.comment.anchor.quote).toBe('target phrase');

    // Viewer can read comments
    const listRes = await viewer.agent.get(`/api/docs/${docId}/comments`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.comments).toHaveLength(1);

    // Viewer cannot resolve
    const viewerResolve = await viewer.agent
      .post(`/api/docs/${docId}/comments/${commentId}/resolve`)
      .set(CSRF);
    expect(viewerResolve.status).toBe(403);

    // Commenter can resolve
    const resolveRes = await commenter.agent
      .post(`/api/docs/${docId}/comments/${commentId}/resolve`)
      .set(CSRF);
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.comment.resolvedAt).toBeTruthy();
  });

  it('scopes GET /api/search?q= strictly to accessible, non-deleted documents', async () => {
    const alice = await registerUser('search-alice@collabdocs.dev', 'Search Alice');
    const bob = await registerUser('search-bob@collabdocs.dev', 'Search Bob');

    const wsRes = await alice.agent.get('/api/workspaces');
    const workspaceId = wsRes.body.workspaces[0].id as string;

    const matchDocRes = await alice.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Quantum Architecture Roadmap' });
    const matchDocId = matchDocRes.body.document.id as string;

    // Simulate worker updating plainText + tsvector search column
    await dbClient.db
      .update(documents)
      .set({
        plainText: 'Microservices crdt convergence latency budget details',
        search: sql`to_tsvector('english', coalesce(${documents.title}, '') || ' Microservices crdt convergence latency budget details')`,
      })
      .where(eq(documents.id, matchDocId));

    const deletedDocRes = await alice.agent
      .post('/api/docs')
      .set(CSRF)
      .send({ workspaceId, title: 'Deleted Convergence Notes' });
    await alice.agent.delete(`/api/docs/${deletedDocRes.body.document.id as string}`).set(CSRF);

    // Alice finds her accessible doc by body keyword
    const aliceSearch = await alice.agent.get('/api/search?q=convergence');
    expect(aliceSearch.status).toBe(200);
    expect(aliceSearch.body.results).toHaveLength(1);
    expect(aliceSearch.body.results[0].id).toBe(matchDocId);
    expect(aliceSearch.body.results[0].snippet).toContain('convergence');

    // Bob (no access) must get zero results for the same query
    const bobBefore = await bob.agent.get('/api/search?q=convergence');
    expect(bobBefore.status).toBe(200);
    expect(bobBefore.body.results).toHaveLength(0);

    // Grant Bob viewer permission -> now he can find it
    await alice.agent
      .post(`/api/docs/${matchDocId}/permissions`)
      .set(CSRF)
      .send({ userId: bob.user.id, role: 'viewer' });

    const bobAfter = await bob.agent.get('/api/search?q=convergence');
    expect(bobAfter.status).toBe(200);
    expect(bobAfter.body.results).toHaveLength(1);
    expect(bobAfter.body.results[0].id).toBe(matchDocId);
  });
});
