# Building CollabDocs: Architecture & Engineering Notes

## Why Local-First + Horizontally Scalable CRDT Sync?

Building a real-time collaborative editor looks straightforward until multiple users edit across separate browser tabs, drop offline mid-sentence, reconnect behind a load balancer, or lose permissions while actively typing. CollabDocs combines **TipTap v3 + Yjs (`y-indexeddb`)** on the client with a **stateless REST API** and **stateful multi-node WebSocket gateways** coordinated through **Redis PubSub** and **PostgreSQL 16**.

## 5 Problems We Solved Along the Way

### 1. Eliminating the Cold-Start Subscribe/Load Race

When Gateway 2 spins up a room for a document that Gateway 1 is already serving, querying Postgres before subscribing to Redis leaves a gap where edits emitted during the SQL round-trip vanish from Gateway 2's state. Subscribing first (`room.ready = false`), buffering arriving Redis frames, loading Postgres snapshot + tail updates, and replaying the buffer closes the gap cleanly.

### 2. Micro-Batching Without Breaking Local-First UX

Persisting every keystroke directly to `doc_updates` creates row churn under burst typing. `PersistenceQueue` holds a 150ms flush window coalescing updates with `Y.mergeUpdates` while local peers immediately receive frames over WebSockets. In our benchmark of 120 rapid keystrokes (`scripts/bench/run-bench.ts`), 150ms batching cut storage appends from **120 writes down to 12 (-90%)** and stored bytes from **2,163 B to 1,191 B (-44.9%)**.

### 3. Safe Advisory-Locked Compaction

Naive compaction (`INSERT snapshot` followed by `DELETE FROM doc_updates WHERE doc_id = $1`) can delete rows inserted concurrently by an active gateway between read and delete. `apps/worker` takes `pg_try_advisory_xact_lock(hashtext(docId))`, merges the snapshot plus exact read IDs with `Y.encodeStateAsUpdate`, and deletes `WHERE id IN (...)` only for those exact IDs — turning 250 updates (`7,111 B`, `5.45 ms` replay) into a single `2,411 B` snapshot (`0.26 ms` replay).

### 4. Instant Mid-Session RBAC Enforcement

Revoking or downgrading a collaborator while their WebSocket is already open cannot wait for ticket expiry. `apps/api` publishes control events on `ctrl:<docId>`, and connected gateways inspect the message, re-check `getEffectiveRole`, drop subsequent mutating frames from downgraded viewers, and emit `WS_MESSAGE_TYPE.CONTROL` frames so the editor flips read-only in place or closes with `4403`.

### 5. Extending Beyond ProseMirror With a Custom Canvas CRDT

Alongside Yjs rich documents, `@collabdocs/crdt` implements a custom per-field **Last-Write-Wins Map** (`CanvasDoc`) with Lamport clocks and **base-62 fractional indexing** (`generateKeyBetween`) so concurrent shape moves, color changes, and z-order stacking resolve deterministically over `WS_MESSAGE_TYPE.CANVAS = 4`.
