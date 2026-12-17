# CollabDocs Performance & Benchmarks

This document records measured benchmark results from running the gateway WebSocket fan-out, persistence micro-batching, and CRDT compaction harnesses in this repository, along with how to reproduce both local and multi-container runs.

## Benchmark Scripts

- **`scripts/bench/run-bench.ts`** — Programmatic benchmark harness executing real `ws` clients (`50` concurrent connections across `5` documents) against `createGatewayServer`:
  - **Local in-process backing mode** (default, `MemoryDocStore` + `MemoryPubSub`):
    ```bash
    pnpm --filter @collabdocs/gateway exec tsx ../../scripts/bench/run-bench.ts
    ```
  - **External Postgres 16 + Redis 7 mode** (requires Docker Compose backing services):
    ```bash
    USE_EXTERNAL_DB=1 pnpm --filter @collabdocs/gateway exec tsx ../../scripts/bench/run-bench.ts
    ```
- **`scripts/bench/k6-ws-sync.js`** — Grafana k6 WebSocket ramp-up script (0 -> 150 VUs) for load-testing the full Nginx + 3-gateway compose cluster:
  ```bash
  k6 run -e WS_PUBLIC_URL=ws://localhost:8080/ws -e DOC_IDS=<doc1,doc2> -e WS_TICKETS=<t1,t2> scripts/bench/k6-ws-sync.js
  ```

---

## Measured Results (`in-process-memory` mode, Windows localhost loopback)

Measured with `pnpm --filter @collabdocs/gateway exec tsx ../../scripts/bench/run-bench.ts` (`50` concurrent WebSocket clients across `5` documents, `75` end-to-end client-to-peer update samples). Results reflect local loopback transport with `MemoryDocStore` + `MemoryPubSub`; external Postgres/Redis network hops add database/broker I/O latency when `USE_EXTERNAL_DB=1` is enabled.

### 1. Gateway Broadcast Fan-out Latency (50 Concurrent Clients, 5 Docs, 75 Samples)

| Topology                                   | Clients | Samples | p50 Latency | p95 Latency | p99 Latency |
| ------------------------------------------ | ------- | ------- | ----------- | ----------- | ----------- |
| 1 Gateway Node                             | 50      | 75      | 4.79 ms     | 6.97 ms     | 7.13 ms     |
| 2 Gateway Nodes (PubSub cross-node fanout) | 50      | 75      | 4.90 ms     | 6.36 ms     | 6.88 ms     |

### 2. Persistence Micro-Batching Impact (120 Rapid Edits @ 4ms Interval)

Comparing `PersistenceQueue` with `batchWindowMs = 1` vs `batchWindowMs = 150` (`Y.mergeUpdates` coalescing):

| Configuration                         | Append Operations | Total Stored Bytes | Write Reduction                                 |
| ------------------------------------- | ----------------- | ------------------ | ----------------------------------------------- |
| Unbatched (`batchWindowMs = 1`)       | 120               | 2,163 B            | —                                               |
| Micro-batched (`batchWindowMs = 150`) | 12                | 1,191 B            | **10x fewer writes (-90.0%)**, **-44.9% bytes** |

### 3. CRDT Snapshot Compaction Impact (250 Sequential Inserts)

| Stage                                      | Update Rows               | Stored Bytes         | Load + Y.Doc Replay Time  |
| ------------------------------------------ | ------------------------- | -------------------- | ------------------------- |
| Before compaction                          | 250                       | 7,111 B              | 5.45 ms                   |
| After compaction (`Y.encodeStateAsUpdate`) | 0 delta rows (1 snapshot) | 2,411 B (**-66.1%**) | 0.26 ms (**~21x faster**) |
