# CollabDocs System Architecture

CollabDocs separates **control-plane REST operations** (`apps/api`) from **stateful real-time CRDT synchronization** (`apps/gateway`) and **asynchronous storage compaction** (`apps/worker`), backed by PostgreSQL 16, Redis 7, and MinIO/S3.

---

## High-Level Topology

![CollabDocs System Architecture](./images/architecture.jpg)

---

## Real-Time Document Initialization & Cross-Node Fanout

![CollabDocs Real-Time Sync & Storage Flow](./images/sync-flow.jpg)

To avoid missing updates arriving on Redis PubSub while loading initial state from PostgreSQL, `RoomManager` follows a **subscribe-then-load** sequence:

1. **Auth & Ticket**: Client requests a short-lived 60s WebSocket ticket from `POST /api/docs/:id/ws-ticket`.
2. **WS Connect**: Client connects to Nginx (`WSS /ws?doc=D&ticket=JWT`), routed via consistent `?doc=` hashing to a gateway replica.
3. **Verify & Subscribe**: Gateway validates and consumes the one-time ticket via Redis `GETDEL`, subscribes to `doc:D` / `awareness:D` / `ctrl:D`, and buffers incoming Redis frames while `room.ready = false`.
4. **Hydrate State**: Gateway loads `doc_snapshots` + ordered `doc_updates` from PostgreSQL, applies buffered Redis updates, and sends `SYNC Step 1` + Awareness + Canvas ops to the client.
5. **Live Edits & Fanout**: User keystrokes and canvas ops arrive as Yjs binary frames, are published to Redis PubSub with a `nodeId`-tagged envelope, and peer gateways broadcast them locally while ignoring their own `nodeId`.
6. **Micro-Batch Persist**: Rapid edits are coalesced in a `150ms` window (`Y.mergeUpdates`) and appended to `doc_updates`.
7. **Compact & Index**: Background worker compacts updates into `doc_snapshots` under an advisory lock and refreshes the Postgres `tsvector` search index.

---

## Storage Lifecycle: Micro-Batching, Compaction & Forward Restore

1. **Persistence Micro-Batching (`PersistenceQueue`, `150ms` window)**: Coalesces high-frequency keystrokes using `Y.mergeUpdates` before calling `appendUpdate` into `doc_updates`, reducing PostgreSQL write churn during burst typing.
2. **Background Compaction (`apps/worker`)**:
   - Finds candidate documents (>200 `doc_updates` rows or updates older than 10 minutes).
   - Acquires `pg_try_advisory_xact_lock(hashtext(docId))` inside a Postgres transaction.
   - Merges `doc_snapshots.state` + exact fetched `doc_updates` rows into a fresh `Y.Doc` (`Y.encodeStateAsUpdate` with GC enabled), upserts `doc_snapshots`, deletes **only those exact update row IDs**, creates an `auto` version snapshot (10-minute cooldown, retaining the newest 50), and updates `documents.plain_text` + `tsvector` FTS column `documents.search`.
3. **Forward Version Restore (`restoreDocContentFromState`)**: Restoring a historical version applies a Yjs delta inside a transaction onto the live document room (`/internal/docs/:id/restore`) rather than rewriting history, keeping all connected clients convergent without forcing disconnects.

---

## Canvas Mode (`@collabdocs/crdt`)

- **Per-Field LWW Element Map (`CanvasDoc`)**: Each shape attribute (`kind`, `x`, `y`, `width`, `height`, `fill`, `text`, `zIndex`, `deleted`) carries a `{ lamport, clientId }` timestamp so concurrent moves and label edits commute without clobbering each other.
- **Base-62 Fractional Indexing (`generateKeyBetween`)**: Computes z-order strings strictly between neighbors (`0-9A-Za-z`), enabling O(1) **Bring Forward** / **Send Backward** reordering with zero document-wide reindexing.
- **Wire Protocol**: Synced over `WS_MESSAGE_TYPE.CANVAS` (`4`) JSON frames inside binary WebSocket messages, persisted and compacted via `doc.getMap('canvas_registers')`.

---

## Authentication, Email OTP & Google OAuth

- **Session Model**: Short-lived JWT `access_token` (`15m`, `httpOnly`) paired with rotating `refresh_token` (`7d`, hashed with SHA-256 in `refresh_tokens`). Reusing a revoked refresh token invalidates the entire token family.
- **Email OTP (`email_otps`)**: Used for mandatory registration verification and forgot-password resets. 6-digit codes are generated with `crypto.randomInt`, hashed with HMAC-SHA256 (`OTP_SECRET` or `JWT_ACCESS_SECRET`), validated in constant time (`timingSafeEqual`), expire after 10 minutes, enforce a 60-second resend cooldown and 5-attempt cap, and are atomically marked consumed (single-use).
- **Resend Integration (`apps/api/src/lib/email.ts`)**: Delivers registration OTP, password reset OTP, and password-changed confirmation emails through Resend's REST API using server-only environment variables (`RESEND_API_KEY`, `EMAIL_FROM`).
- **Google Identity Services (`apps/api/src/lib/google.ts`)**: Verifies Google ID tokens cryptographically against Google's JWKS endpoint via `jose` (issuer, audience, expiry, and `email_verified`), supporting sign-in, automatic account creation, and conflict-checked link/unlink from **Settings**.
- **Security Headers & CSRF**: All mutating `/api/*` routes require `X-Requested-With`, rate limiters guard auth endpoints by IP and email, and root `.env` is loaded automatically on API startup without overriding explicitly set variables.
