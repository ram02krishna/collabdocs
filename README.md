# CollabDocs

CollabDocs is a real-time collaborative block editor and shared canvas product built with Next.js, TipTap, Yjs, Express, WebSockets, PostgreSQL, Redis, and MinIO.

## Key Features

- **Real-Time Rich Text Collaboration**: TipTap v3 block editor synchronized via Yjs CRDT updates over WebSockets, with `y-indexeddb` offline storage, live collaborator carets, Notion-style formatting toolbar, text/background colors, clickable Document Outline (`H1`–`H3`), and word/reading-time stats.
- **Code Blocks with Syntax Highlighting**: 32 language options with VS Code Dark+ syntax highlighting, proper `Tab` / `Shift+Tab` indentation, smart `Enter` auto-indent, one-click **Format**, and copy/delete controls.
- **Collaborative Canvas Mode**: Vector whiteboard (`@collabdocs/crdt`) supporting rectangles, diamonds, ellipses, arrows, lines, pen, sticky notes, text boxes, Clean/Sketch/Chalkboard modes, monochrome mode, eraser trail animations, and SVG/PNG/JSON export using a custom LWW Element-Map CRDT with Lamport timestamps and base-62 fractional z-ordering.
- **Rich Blocks & Media Uploads**: `/` slash command menu, callouts (`info`, `warn`, `success`, `danger`), tables, task lists, Markdown export/print, and presigned MinIO/S3 image uploads.
- **Comments, Trash, Search & Version History**: Anchored inline comments (`Y.RelativePosition`) with `Open` / `Resolved` / `All` filters, dedicated **Trash** page (`/trash`) with restore and empty-trash controls, full-text Postgres `tsvector` search (`Ctrl/Cmd+K`) with recent docs, collaborator follow mode, automatic snapshot compaction (`apps/worker`), and version restore.
- **Authentication, Google OAuth & Account Management**: Argon2id password hashing, mandatory Email OTP verification during registration, OTP-based Forgot Password reset, Resend email delivery, **Sign in with Google** and link/unlink in **Settings** (`/settings`), editable display name, sign out other devices, JWT access tokens with rotating refresh tokens, single-use WebSocket tickets, and per-document roles (`owner`, `editor`, `commenter`, `viewer`).
- **Polished Workspace UX**: Inline document & workspace rename, refined light & dark themes, keyboard shortcuts modal (`Ctrl+/`), and responsive mobile drawer support.

## Routes

- `/` is the public landing page.
- `/home` is the signed-in workspace dashboard.
- `/d/[id]` opens a document or canvas directly.
- `/signin` and `/register` handle account access.

## Tech Stack

| Layer                              | Technologies                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Frontend (`apps/web`)              | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, TipTap v3, Yjs, TanStack Query |
| REST API (`apps/api`)              | Express, Zod validation, Prisma ORM, Argon2id, `jose` JWTs, Resend email API, Google OAuth  |
| WebSocket Gateway (`apps/gateway`) | `ws`, `y-protocols`, Redis PubSub, token-bucket rate limiting                               |
| Background Worker (`apps/worker`)  | PostgreSQL snapshot compaction (`pg_try_advisory_xact_lock`), FTS indexing                  |
| Shared Packages                    | `@collabdocs/shared`, `@collabdocs/db`, `@collabdocs/crdt`                                  |
| Infrastructure                     | PostgreSQL 16, Redis 7, MinIO, Nginx, Prometheus, Grafana                                   |

## Architecture

![CollabDocs System Architecture](./docs/images/architecture.jpg)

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

1. Copy `.env.example` to `.env` and fill in your secrets (the API and standalone database commands automatically load the root `.env`):
   ```bash
   cp .env.example .env
   ```
   Optional auth integrations:
   - **Email OTP & Forgot Password**: set `RESEND_API_KEY`, `EMAIL_FROM`, and `OTP_SECRET`
   - **Google Sign-In & Linking**: set `GOOGLE_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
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

## AI summaries (optional)

Set `GEMINI_API_KEY` in `.env`, then run the Python service in a second terminal:

```bash
cd apps/ai
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000 --env-file ../../.env
```

With Docker, export `GEMINI_API_KEY` in your shell before `docker compose ... up --build`.

**Ask AI** (`/ask`) answers questions from your documents (RAG). It needs Postgres with
`pgvector`; the compose file uses `pgvector/pgvector:pg16`. The worker embeds changed documents
when `AI_SERVICE_URL` and `AI_INTERNAL_SECRET` are set.

If you have a database volume from `postgres:16-alpine`, dump it first and restore into a fresh
volume: moving a data directory from Alpine to Debian can corrupt text indexes.

## Running Everything with Docker

The compose file now also builds and runs the web app (the `NEXT_PUBLIC_*` URLs are baked in at build time, override them via environment variables):

```bash
docker compose -f infra/docker-compose.yml up --build
```

Web: `http://localhost:3000` · API: `http://localhost:4000` · WebSocket via nginx: `ws://localhost:8080/ws`.

## Validation

```bash
pnpm lint && pnpm typecheck && pnpm test   # tests need the workspace packages built
```

GitHub Actions also builds the API, workspace packages, and web application on pushes and pull requests to `main`.

## Monitoring (Optional)

Start Prometheus (`http://localhost:9090`) and Grafana (`http://localhost:3001`, login `admin` / `admin`) alongside the services:

```bash
docker compose -f infra/docker-compose.yml --profile observability up -d
```

## Documentation

- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System architecture, sync flow, and storage compaction
- [docs/API.md](./docs/API.md) — REST API routes and role permissions

## License

Proprietary. All rights reserved. See [LICENSE](./LICENSE).
