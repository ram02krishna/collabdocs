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
   pnpm --filter @collabdocs/web build
   ```
4. Run services in development:
   ```bash
   pnpm dev
   ```

## Observability (Prometheus & Grafana)

- **Metrics endpoints** (`prom-client`, internal network only; `/metrics` is blocked at Nginx):
  - API: `http://localhost:4000/metrics`
  - Gateway: `http://localhost:4001/metrics`
  - Worker: `http://localhost:9092/metrics`
- Start the full observability stack alongside the services:
  ```bash
  docker compose -f infra/docker-compose.yml --profile observability up -d
  ```
- Open Prometheus at `http://localhost:9090` and Grafana at `http://localhost:3001` (`admin` / `admin`) with the pre-provisioned **CollabDocs Real-Time Overview** dashboard.
