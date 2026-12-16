# CollabDocs

A real-time collaborative block editor (Notion-lite) built with Next.js, TipTap, Yjs, Express, WebSockets, Postgres, Redis, and MinIO.

## Local Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start local backing services (Postgres 16, Redis 7, MinIO):
   ```bash
   docker compose -f infra/docker-compose.yml up -d
   ```
3. Install dependencies and verify checks:
   ```bash
   pnpm install
   pnpm typecheck
   pnpm lint
   pnpm test
   ```
4. Run services in development:
   ```bash
   pnpm dev
   ```
