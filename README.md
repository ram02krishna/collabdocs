# CollabDocs

A real-time collaborative block editor and infinite whiteboard built with **Next.js 15 App Router**, **TipTap v3**, **Yjs**, **Express**, **WebSockets (`ws`)**, **PostgreSQL 16**, **Redis 7**, and **MinIO (S3)**.

## Features

- **Real-Time CRDT Collaboration**: Local-first TipTap v3 block editor synced via Yjs + `y-indexeddb` offline persistence and live collaborator carets.
- **Custom Canvas Mode (`@collabdocs/crdt`)**: Multi-user vector canvas synced over binary WebSocket frames (`WS_MESSAGE_TYPE.CANVAS = 4`) using a custom per-field LWW-Element-Map CRDT with Lamport timestamps and base-62 fractional z-indexing.
- **Rich Blocks & Media**: `/` Slash command menu, Callouts, language-tagged Code Blocks, Tables, Task Lists, and presigned S3/MinIO image uploads.
- **Anchored Comments & Version History**: Yjs `RelativePosition` comment anchors, live resolution/replies, automated background compaction (`apps/worker`), and forward-only snapshot restoration.
- **Access Control & Security**: Argon2id password hashing, rotating refresh-token families, short-lived single-use WebSocket JWT tickets, per-document RBAC overrides (`owner`, `editor`, `commenter`, `viewer`), live mid-session downgrade/revocation, token-bucket rate limiting, and slow-consumer backpressure protection.
- **Full-Text Search & Export**: `Ctrl/Cmd+K` command palette backed by PostgreSQL `tsvector` GIN search (`GET /api/search?q=`), collaborator Follow Mode, and GitHub-Flavored Markdown export.
- **Observability & Production Ready**: Prometheus `/metrics` endpoints (`api`, `gateway`, `worker`), provisioned Grafana dashboard, Caddy HTTPS production compose stack, and Postgres backup scripts.

---

## Monorepo Layout

| Package / App     | Purpose                                                                                             |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `apps/web`        | Next.js 15 App Router UI, TipTap v3 editor, `CanvasCollabClient`, search & history drawers          |
| `apps/api`        | Express REST API (auth, workspaces, docs, RBAC, share links, comments, uploads, FTS search)         |
| `apps/gateway`    | Stateful WebSocket server (`ws`) with `RoomManager`, `PersistenceQueue`, Redis PubSub & rate limits |
| `apps/worker`     | Background snapshot compactor (`pg_try_advisory_xact_lock`), FTS indexer, token cleanup             |
| `packages/shared` | Shared `zod` schemas, protocol constants, errors, pino logger, `RedisPubSub`, Yjs helpers           |
| `packages/db`     | Drizzle ORM schema, migrations, seed script, `PostgresDocStore`, role helpers                       |
| `packages/crdt`   | Custom LWW-Element-Map (`CanvasDoc`) and base-62 fractional indexing (`generateKeyBetween`)         |

---

## Local Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start local backing services (PostgreSQL 16, Redis 7, MinIO):
   ```bash
   docker compose -f infra/docker-compose.yml up -d postgres redis minio minio-init
   ```
3. Install dependencies, migrate, and seed demo data:
   ```bash
   pnpm install
   pnpm db:migrate
   pnpm db:seed
   ```
4. Verify checks:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm --filter @collabdocs/web build
   ```
5. Run services in development:
   ```bash
   pnpm dev
   ```

---

## Observability (Prometheus & Grafana)

- **Internal `/metrics` endpoints** (`prom-client`, blocked externally at Nginx/Caddy):
  - API: `http://localhost:4000/metrics`
  - Gateway: `http://localhost:4001/metrics`
  - Worker: `http://localhost:9092/metrics`
- Launch the full compose stack with Prometheus & Grafana:
  ```bash
  docker compose -f infra/docker-compose.yml --profile observability up -d
  ```
- Prometheus runs on `http://localhost:9090` and Grafana on `http://localhost:3001` (`admin` / `admin`) with the pre-provisioned **CollabDocs Real-Time Overview** dashboard.

---

## Documentation

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System topology, sequence diagrams, and storage lifecycle
- [docs/API.md](./docs/API.md) — REST endpoints and minimum role requirements
- [docs/DECISIONS.md](./docs/DECISIONS.md) — Architecture Decision Records (ADRs)
- [docs/SECURITY.md](./docs/SECURITY.md) — Abuse cases and security controls
- [docs/BENCHMARKS.md](./docs/BENCHMARKS.md) — Gateway fanout, batching, and compaction measurements
- [docs/DEPLOY.md](./docs/DEPLOY.md) — Free-tier Vercel + VPS/Caddy production deployment runbook
- [docs/BLOG_DRAFT.md](./docs/BLOG_DRAFT.md) & [docs/DEMO_AND_INTERVIEW.md](./docs/DEMO_AND_INTERVIEW.md) — Portfolio write-up and demo guide
