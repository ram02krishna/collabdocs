# Free-Tier & Single-VPS Production Deployment Guide

CollabDocs separates the static/SSR frontend (`apps/web`) from the stateful real-time cluster (`api`, `gateway-1`, `gateway-2`, `worker`, Postgres 16, Redis 7, MinIO):

- **Frontend (`apps/web`)**: Deploy to **Vercel** (Hobby free tier).
- **Backend + Storage**: Deploy to a free-tier ARM/x86 VM (e.g., **Oracle Cloud Always Free** 4 OCPU / 24 GB RAM or a \$5/mo VPS) via Docker Compose + **Caddy** automatic Let's Encrypt HTTPS.

---

## 1. Backend Setup (VPS + Caddy)

1. Point two DNS A records to your VPS public IP:
   - `api.<your-domain>` -> API & WebSocket gateway (`Caddyfile` routes `/ws*` to gateways with consistent `?doc=` hashing and `/api/*` to Express)
   - `storage.<your-domain>` -> MinIO presigned image uploads/downloads
2. Copy the production env template and generate strong secrets:
   ```bash
   cp infra/prod/.env.prod.example infra/prod/.env.prod
   openssl rand -hex 32   # Repeat for JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, WS_TICKET_SECRET
   ```
3. Run the rollout script:
   ```bash
   chmod +x scripts/deploy.sh scripts/backup-postgres.sh
   ./scripts/deploy.sh
   ```
4. Seed demo users/documents if launching a public portfolio demo:
   ```bash
   docker compose -f infra/prod/docker-compose.prod.yml --env-file infra/prod/.env.prod \
     run --rm api node -e "import('@collabdocs/db').then(m => m.seedDatabase(process.env.DATABASE_URL))"
   ```

---

## 2. Frontend Setup (Vercel)

1. Import the repository in Vercel and set **Root Directory** to `apps/web` (or configure monorepo build command `pnpm --filter @collabdocs/web build`).
2. Configure environment variables:
   - `NEXT_PUBLIC_API_URL=https://api.<your-domain>`
   - `NEXT_PUBLIC_WS_URL=wss://api.<your-domain>/ws`
   - `NEXT_PUBLIC_DEMO_MODE=true` _(optional: displays Demo Alice / Demo Bob quick-fill buttons on `/login`)_
3. Ensure `WEB_ORIGIN` on the backend matches your exact `https://...` Vercel URL (`cors({ origin, credentials: true })`). Because cross-subdomain HTTP-only cookies require matching parent site or `SameSite=None; Secure`, deploying frontend on `collabdocs.<your-domain>` and backend on `api.<your-domain>` keeps cookies first-party under TLS.

---

## 3. Backups & Restore

Schedule daily backups via cron (`crontab -e`):

```cron
0 3 * * * cd /opt/collabdocs && ./scripts/backup-postgres.sh >> /var/log/collabdocs-backup.log 2>&1
```

Restore from any `.dump` archive:

```bash
docker compose -f infra/prod/docker-compose.prod.yml --env-file infra/prod/.env.prod \
  exec -T postgres pg_restore -U collabdocs -d collabdocs --clean --if-exists < /var/backups/collabdocs/collabdocs_<timestamp>.dump
```
