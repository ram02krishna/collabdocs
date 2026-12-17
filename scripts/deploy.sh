#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-infra/prod/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-infra/prod/.env.prod}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE. Copy infra/prod/.env.prod.example and set production secrets first." >&2
  exit 1
fi

echo "==> Building latest service images..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build api gateway-1 gateway-2 worker

echo "==> Ensuring Postgres, Redis, and MinIO are healthy..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d postgres redis minio minio-init

echo "==> Running Drizzle database migrations..."
set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
set +a
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" run --rm \
  -e DATABASE_URL="postgresql://${POSTGRES_USER:-collabdocs}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-collabdocs}" \
  api node -e "import('@collabdocs/db').then(m => m.runMigrations(process.env.DATABASE_URL))"

echo "==> Performing rolling recreate of backend services..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --no-deps --remove-orphans \
  api gateway-1 gateway-2 worker caddy

echo "==> Waiting for API readiness..."
for i in $(seq 1 30); do
  if docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T api \
    node -e "fetch('http://127.0.0.1:4000/readyz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
    echo "==> Deploy succeeded."
    exit 0
  fi
  sleep 2
done

echo "API failed readiness check after rollout." >&2
exit 1
