# CollabDocs Demo Script & Interview Guide

## 3-Minute Live Portfolio Demo Flow

1. **Multi-User Collaboration & Awareness**:
   - Open two browser windows on `/login` (`NEXT_PUBLIC_DEMO_MODE=true` -> click **Demo Alice** in Window 1 and **Demo Bob** in Window 2).
   - Open the shared document; point out synced badges, live collaborator pills, and live remote carets (`@tiptap/extension-collaboration-caret`).
   - Use `/` Slash Menu to insert a Callout, Code Block (choose TypeScript), Table, and drag-and-drop an image (presigned MinIO PUT/GET upload).
2. **Follow Mode, Comments & Export**:
   - Click Bob's collaborator pill in Alice's header to jump/follow Bob's cursor live.
   - Highlight a phrase, add an anchored comment (`Y.RelativePosition`), then have Bob type a long prefix before the highlighted range — note the highlight and sidebar quote remain pinned to the right text.
   - Click **Export MD** to download clean GitHub-Flavored Markdown.
3. **Offline Recovery & Forward Restore**:
   - Toggle Browser DevTools Network -> **Offline** on Bob, edit offline, toggle back online -> watch Yjs merge automatically.
   - Open **History** drawer, restore an earlier snapshot, and show all tabs updating in place without a hard refresh.
4. **Infinite Canvas Mode & Search**:
   - Press `Ctrl+K` / `Cmd+K` to search across accessible documents using Postgres `tsvector`.
   - Click **New** -> **Canvas Board**, drag shapes across both windows, and show live z-order **Forward/Backward** fractional indexing (`packages/crdt`).

---

## Key Technical Interview Q&A

- **Why not store plain JSON/HTML instead of Yjs CRDT deltas?**
  Concurrent edits to overlapping ranges would lose updates (last-write-wins at document granularity). Yjs represents structure as an immutable causal operation log so offline IndexedDB buffers and multi-node WebSockets converge identically without a single lock server.
- **How do you prevent slow clients from OOM-ing a gateway node?**
  `apps/gateway` tracks `ws.bufferedAmount`; if a socket stays above 4 MB for 10 seconds, it closes the client cleanly with `1013` (`SLOW_CONSUMER`), forcing reconnect & delta catch-up instead of starving healthy peers.
- **Why consistent hashing (`hash $arg_doc consistent`) at Nginx/Caddy?**
  Routing all connections for `doc=X` to the same gateway maximizes shared in-memory `Y.Doc` room reuse and minimizes redundant Redis PubSub cross-node fanout, while Redis PubSub + Postgres guarantee correctness across node restarts or hash ring shifts.
- **How are metrics scraped without exposing internal endpoints?**
  Nginx (`infra/nginx/nginx.conf`) and Caddy (`infra/prod/Caddyfile`) explicitly return `403` on `/internal/*` and `/metrics`, keeping `/metrics` reachable only on the private Docker network (`infra/prometheus/prometheus.yml`).
