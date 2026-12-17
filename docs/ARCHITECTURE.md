# CollabDocs System Architecture

CollabDocs separates **control-plane REST operations** (`apps/api`) from **stateful real-time CRDT synchronization** (`apps/gateway`) and **asynchronous storage compaction** (`apps/worker`), backed by PostgreSQL 16, Redis 7, and MinIO/S3.

---

## High-Level Topology

```mermaid
flowchart LR
  Browser["Next.js Web Client (TipTap v3 + Yjs + IndexedDB)"]
  Proxy["Nginx / Caddy Reverse Proxy (consistent ?doc= hashing)"]
  API["apps/api (Express REST :4000)"]
  GW1["apps/gateway-1 (:4001)"]
  GW2["apps/gateway-2 (:4001)"]
  Redis["Redis 7 (PubSub + One-Time WS Tickets + Rate Limit)"]
  PG["PostgreSQL 16 (Docs, Auth, doc_snapshots, doc_updates)"]
  Worker["apps/worker (Compaction + FTS Index :9092)"]
  MinIO["MinIO / S3 (Presigned Image Assets :9000)"]

  Browser -->|"HTTPS /api/*"| Proxy
  Browser -->|"WSS /ws?doc=ID&ticket=JWT"| Proxy
  Browser -->|"Presigned PUT/GET"| MinIO
  Proxy -->|"/api/*"| API
  Proxy -->|"consistent hash $arg_doc"| GW1
  Proxy -->|"consistent hash $arg_doc"| GW2
  API --> PG
  API --> Redis
  API --> MinIO
  API -.->|"POST /internal/docs/:id/restore"| GW1
  GW1 <-->|"doc:* / awareness:* / ctrl:*"| Redis
  GW2 <-->|"doc:* / awareness:* / ctrl:*"| Redis
  GW1 --> PG
  GW2 --> PG
  Worker --> PG
```

---

## Real-Time Document Initialization & Cross-Node Fanout

To avoid missing updates arriving on Redis PubSub while loading initial state from PostgreSQL, `RoomManager` follows a **subscribe-then-load** sequence:

```mermaid
sequenceDiagram
  participant C1 as Client 1 (Gateway 1)
  participant GW1 as Gateway 1
  participant Redis as Redis PubSub
  participant PG as PostgreSQL
  participant GW2 as Gateway 2

  C1->>GW1: WS Upgrade /ws?doc=D&ticket=JWT
  GW1->>Redis: Consume single-use jti (GETDEL)
  GW1->>Redis: SUBSCRIBE doc:D, awareness:D, ctrl:D
  Note over GW1: Buffer incoming Redis frames while room.ready = false
  GW1->>PG: Load doc_snapshots + ordered doc_updates
  GW1->>GW1: Apply snapshot, updates, then buffered Redis updates
  GW1->>C1: SYNC Step 1 + existing Awareness + Canvas ops
  C1->>GW1: Binary SYNC update frame (msgType=0)
  GW1->>PG: Enqueue into 150ms Y.mergeUpdates PersistenceQueue
  GW1->>Redis: PUBLISH doc:D (nodeId-tagged envelope)
  Redis->>GW2: Deliver frame to peer gateway
  GW2->>GW2: Ignore self-nodeId; apply remote update & fan out locally
```

---

## Storage Lifecycle: Micro-Batching, Compaction & Forward Restore

1. **Persistence Micro-Batching (`PersistenceQueue`, `150ms` window)**: Coalesces high-frequency keystrokes using `Y.mergeUpdates` before calling `appendUpdate` into `doc_updates` (reducing 120 rapid edits to 12 writes in benchmarks — see [BENCHMARKS.md](./BENCHMARKS.md)).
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
