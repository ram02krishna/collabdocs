# Architecture Decision Records (ADRs)

## ADR-001: Strict TypeScript Monorepo with pnpm Workspaces

- **Context**: CollabDocs spans a Next.js web app, Express API, WebSocket gateway, background worker, and shared database/CRDT libraries.
- **Decision**: Use `pnpm` workspaces with a shared `tsconfig.base.json` enforcing `strict: true` and `noUncheckedIndexedAccess: true`, and centralize environment parsing in `@collabdocs/shared` via `loadConfig(schema)`.
- **Consequences**: Prevents drift across protocol constants, zod schemas, and error codes while catching undefined array/map indexing at compile time.

## ADR-002: TipTap v3 + `@tiptap/extension-collaboration-caret`

- **Context**: TipTap renamed its collaboration cursor extension from `@tiptap/extension-collaboration-cursor` in v2 to `@tiptap/extension-collaboration-caret` in v3, and added native React 19 support in v3.
- **Decision**: Target TipTap v3 with React 19 and pin exact dependency versions in `pnpm-lock.yaml`.
- **Consequences**: Avoids React 19 peer dependency conflicts and keeps collaboration cursor/caret behavior aligned with current TipTap documentation.

## ADR-003: Database Schema Refinements (`citext`, `family_id`, and Role Precedence)

- **Context**: Section 6 defines the core relational schema, while Phase 1/2/9 specify case-insensitive email lookups, refresh token family revocation on reuse, and explicit document-level permission overrides.
- **Decision**:
  1. Enable `citext` and `pgcrypto` in the initial migration and store `users.email` as `citext` for case-insensitive uniqueness.
  2. Add `family_id` (`uuid`) to `refresh_tokens` so reusing an already-rotated token revokes every token in that family in a single query.
  3. In `getEffectiveRole(userId, docId)`, an explicit `doc_permissions` row takes precedence over `workspace_members` so per-document downgrades (e.g., workspace `editor` downgraded to `viewer`) take effect immediately.
- **Consequences**: Simplifies auth queries, keeps token rotation reuse detection atomic, and makes per-document permission revocation/downgrade deterministic.

## ADR-004: Subscribe-Before-Load Room Initialization

- **Context**: Horizontally scaled gateway nodes subscribe to Redis PubSub channels (`doc:<id>`) and load snapshots/deltas from PostgreSQL. If Postgres is queried before Redis subscription completes, concurrent edits from sibling nodes during load can be silently missed.
- **Decision**: In `RoomManager.getOrCreateRoom`, subscribe to `doc:<id>`, `awareness:<id>`, and `ctrl:<id>` first while buffering incoming PubSub payloads (`room.ready = false`), then load Postgres state and replay buffered messages before opening sync.
- **Consequences**: Eliminates the subscribe/load race window at the cost of holding a brief in-memory buffer per cold room load.

## ADR-005: Single-Use WebSocket Tickets Over Direct Cookie Auth on Upgrade

- **Context**: Sending long-lived cookies directly over cross-origin WebSocket upgrades complicates token revocation and cross-domain deployments (e.g., Vercel frontend + separate gateway origin).
- **Decision**: Clients mint a 30-second single-use HMAC ticket via `POST /api/docs/:id/ws-ticket` containing `{ userId, docId, role, jti }`. Gateways verify the signature and consume `jti` atomically via `RedisTicketStore` (`SET ... GET` / `GETDEL`).
- **Consequences**: Short-lived, non-replayable WS credentials that decouple HTTP cookie scoping from WebSocket scaling.

## ADR-006: Forward-Only CRDT Restore vs. Snapshot Overwrite

- **Context**: Overwriting `doc_snapshots` and wiping `doc_updates` during version restore breaks offline Yjs clients holding older state vectors in `y-indexeddb`.
- **Decision**: Version restoration calls `restoreDocContentFromState` on the active gateway room (via `/internal/docs/:id/restore`), generating a standard Yjs transaction delta replacing visible content.
- **Consequences**: Connected and reconnecting offline peers merge forward cleanly through normal SyncStep1/SyncStep2 reconciliation.

## ADR-007: Per-Field LWW Element Map + Base-62 Fractional Indexing for Canvas Mode

- **Context**: Whiteboard shapes frequently experience concurrent edits to orthogonal fields (User A dragging `x`/`y` while User B edits `text` or `fill`) plus frequent z-order adjustments.
- **Decision**: Implement a custom `CanvasDoc` per-property LWW register map with `(lamport, clientId)` ordering and base-62 `generateKeyBetween` fractional z-keys over `WS_MESSAGE_TYPE.CANVAS = 4`, storing registers inside `Y.Map('canvas_registers')` for automatic persistence and compaction reuse.
- **Consequences**: Zero schema changes required to support infinite-canvas documents, commutative concurrency across independent properties, and O(1) z-order inserts.
