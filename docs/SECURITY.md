# CollabDocs Security Model

## 1. Protected Assets

- **Document Content & Snapshots** (`doc_updates`, `doc_snapshots`, `doc_versions`, `plain_text`): Confidential collaborative text and history.
- **User Credentials & Sessions** (`users.password_hash`, `refresh_tokens`, access JWTs, single-use WS tickets): Authentication and authorization boundaries.
- **Uploaded Assets** (`assets`, MinIO objects): User-uploaded images scoped to document permissions.
- **Service Availability & Memory** (`apps/gateway`, `apps/api`, `Postgres`, `Redis`): Protection against floods, slow-consumer OOM, and oversized CRDT payloads.

## 2. Threat Actors

- **Unauthenticated Internet User**: Attempts credential stuffing, CSRF, or probing unauthenticated routes.
- **Low-Privilege Collaborator (`viewer` / `commenter`)**: Attempts to forge binary Yjs `sync step2` or `update` frames over WebSocket, or call editor/owner REST routes.
- **Revoked / Downgraded User**: Continues holding an open WebSocket after an owner revokes or downgrades access.
- **Abusive / Buggy Client**: Floods WebSocket messages, opens excessive connections, sends multi-megabyte CRDT updates, or stops reading from its TCP socket (slow consumer).
- **Malicious Content Author**: Attempts stored XSS via pasted HTML or `javascript:` / `data:` link URLs.

## 3. Abuse Cases & Mitigations

| #   | Abuse Case                                                | Mitigation                                                                                                                                                                                              | Enforcement Location                                                  |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | **Forged CRDT Writes by Viewer/Commenter**                | Gateway stores verified `role` per connection and inspects every incoming Yjs sync frame (`step2` and `update`), dropping mutating frames from non-editors.                                             | `apps/gateway/src/roomManager.ts`                                     |
| 2   | **Stale WebSocket Session After Revocation or Downgrade** | API publishes `role_changed` / `access_revoked` / `doc_deleted` to `doc:ID:control`. Gateways re-resolve `getEffectiveRole(userId, docId)` immediately, downgrading `conn.role` or closing with `4403`. | `apps/gateway/src/roomManager.ts`, `apps/api/src/routes/documents.ts` |
| 3   | **WebSocket Ticket Replay / Sharing**                     | Tickets are 60-second HS256 JWTs bound to `(userId, docId, role, jti)`. Gateway verifies `docId` matches and enforces single-use via Redis `SET NX` on `jti`.                                           | `apps/gateway/src/ticketAuth.ts`, `apps/gateway/src/ticketStore.ts`   |
| 4   | **Awareness / Cursor Spoofing**                           | Each connection binds its own `awarenessClientId` on first update; updates referencing another connection's `clientId` or switching `clientId`s are dropped.                                            | `apps/gateway/src/roomManager.ts`                                     |
| 5   | **WebSocket Message Flood (DoS)**                         | Per-connection token bucket (200 msg/s, burst 400) + per-user cross-connection Redis `INCR` rate limit. Repeated violations close only the abusive socket with `4408`.                                  | `apps/gateway/src/rateLimit.ts`, `apps/gateway/src/server.ts`         |
| 6   | **Slow-Consumer Memory Exhaustion**                       | Gateway monitors `ws.bufferedAmount`; if a socket remains above 4 MB continuously for 10 s, it is closed with `1013` and logged/counted.                                                                | `apps/gateway/src/server.ts`                                          |
| 7   | **Oversized Payload / Document Bomb**                     | `ws` enforces `maxPayload: 1 MB`, `RoomManager` rejects >1 MB updates, and closes rooms with `1009` if reconstructed `Y.Doc` exceeds 20 MB.                                                             | `apps/gateway/src/server.ts`, `apps/gateway/src/roomManager.ts`       |
| 8   | **Connection Exhaustion**                                 | Enforced caps per document (200 connections) and per user (20 connections) rejecting excess sockets with `4408`.                                                                                        | `apps/gateway/src/server.ts`, `apps/gateway/src/roomManager.ts`       |
| 9   | **Refresh Token Theft / Replay**                          | Passwords hashed with `argon2id`. Refresh tokens are `httpOnly` `SameSite=Lax` cookies stored as SHA-256 hashes; reusing a rotated token revokes the entire `family_id`.                                | `apps/api/src/routes/auth.ts`                                         |
| 10  | **CSRF & IDOR on REST Routes**                            | All state-changing `/api/*` requests require `X-Requested-With`, strict CORS origin, `zod` UUID param validation, and `getEffectiveRole` checks on every `:id` route.                                   | `apps/api/src/middleware/csrf.ts`, `apps/api/src/routes/documents.ts` |
| 11  | **Stored XSS via Pasted HTML / Unsafe Links**             | TipTap/ProseMirror schema allow-lists permitted nodes/marks; `isAllowedLinkUri` restricts links to `http:`, `https:`, `mailto:`, and relative paths.                                                    | `apps/web/lib/collab/sanitize.ts`                                     |
| 12  | **Brute-Force Login / Registration**                      | Fixed-window rate limiters enforced per IP and per normalized email on `/api/auth/login` and `/api/auth/register`.                                                                                      | `apps/api/src/routes/auth.ts`, `apps/api/src/lib/rateLimit.ts`        |
