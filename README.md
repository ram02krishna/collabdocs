# CollabDocs

CollabDocs is a final-year computer science project: a real-time collaborative block editor and shared canvas application built with Next.js, TipTap, Yjs, Express, WebSockets, PostgreSQL, Redis, and MinIO.

## Key Features

- **Real-Time Rich Text Collaboration**: TipTap v3 block editor synchronized via Yjs CRDT updates over WebSockets, with `y-indexeddb` offline storage and live collaborator carets.
- **Collaborative Canvas Mode**: Vector whiteboard (`@collabdocs/crdt`) supporting rectangles, ellipses, sticky notes, and text boxes using a custom Last-Write-Wins (LWW) Element-Map CRDT with Lamport timestamps and base-62 fractional z-ordering.
- **Rich Blocks & Media Uploads**: `/` slash command menu, callouts, language-tagged code blocks, tables, task lists, and presigned MinIO/S3 image uploads.
- **Comments, Search & Version History**: Anchored inline comments (`Y.RelativePosition`), full-text Postgres `tsvector` search (`Ctrl/Cmd+K`), collaborator follow mode, Markdown export, automatic snapshot compaction (`apps/worker`), and version restore.
- **Authentication & Access Control**: Argon2id password hashing, JWT access tokens with rotating refresh tokens, single-use WebSocket tickets, per-document roles (`owner`, `editor`, `commenter`, `viewer`), and live permission updates.

## Tech Stack

| Layer                              | Technologies                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Frontend (`apps/web`)              | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TipTap v3, Yjs, TanStack Query |
| REST API (`apps/api`)              | Express, Zod validation, Prisma ORM, Argon2id, `jose` JWTs                                  |
| WebSocket Gateway (`apps/gateway`) | `ws`, `y-protocols`, Redis PubSub, token-bucket rate limiting                               |
| Background Worker (`apps/worker`)  | PostgreSQL snapshot compaction (`pg_try_advisory_xact_lock`), FTS indexing                  |
| Shared Packages                    | `@collabdocs/shared`, `@collabdocs/db`, `@collabdocs/crdt`                                  |
| Infrastructure                     | PostgreSQL 16, Redis 7, MinIO, Nginx, Prometheus, Grafana                                   |

## Project Structure

```text
collabdocs/
├── apps/
│   ├── web/        # Next.js frontend (editor, canvas, auth, search, history, comments)
│   ├── api/        # Express REST API & permission management
│   ├── gateway/    # Stateful WebSocket sync server with micro-batch persistence
│   └── worker/     # Periodic Yjs snapshot compaction & cleanup worker
├── packages/
│   ├── crdt/       # Custom LWW-Element-Map & base-62 fractional indexing for canvas mode
│   ├── db/         # Prisma ORM schema, migrations, and seed script
│   └── shared/     # Shared types, validation schemas, logger, and Redis PubSub
├── infra/          # Docker Compose, Nginx, Prometheus, and Grafana configs
└── docs/           # System architecture and API reference
```

## Running Locally

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL, Redis, and MinIO:
   ```bash
   docker compose -f infra/docker-compose.yml up -d postgres redis minio minio-init
   ```
3. Install dependencies and seed demo users (`alice@collabdocs.dev` / `bob@collabdocs.dev`, password `Password123!`). The API applies pending migrations on startup (`AUTO_MIGRATE=true`, the default), so a separate migrate step is optional (`pnpm db:migrate` still works):
   ```bash
   pnpm install
   pnpm db:migrate   # optional when AUTO_MIGRATE is enabled
   pnpm db:seed
   ```
4. Build and run in development:
   ```bash
   pnpm dev
   ```
   - Web app: `http://localhost:3000`
   - API server: `http://localhost:4000`
   - WebSocket gateway: `ws://localhost:4001/ws`

## Running Everything with Docker

The compose file now also builds and runs the web app (the `NEXT_PUBLIC_*` URLs are baked in at build time, override them via environment variables):

```bash
docker compose -f infra/docker-compose.yml up --build
```

Web: `http://localhost:3000` · API: `http://localhost:4000` · WebSocket via nginx: `ws://localhost:8080/ws`.

## Testing

```bash
pnpm lint && pnpm typecheck && pnpm test
```

Unit tests (Vitest) cover the CRDT (fractional index and canvas convergence), plain-text extraction, rate limiting, link sanitisation and redirect safety.

## Monitoring (Optional)

Start Prometheus (`http://localhost:9090`) and Grafana (`http://localhost:3001`, login `admin` / `admin`) alongside the services:

```bash
docker compose -f infra/docker-compose.yml --profile observability up -d
```

## Documentation

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System architecture, sync flow, and storage compaction
- [docs/API.md](./docs/API.md) — REST API routes and role permissions
