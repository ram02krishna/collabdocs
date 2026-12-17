#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-infra/prod/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-infra/prod/.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/collabdocs}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/collabdocs_${STAMP}.dump"

echo "==> Dumping Postgres database to $OUT_FILE..."
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-collabdocs}" -d "${POSTGRES_DB:-collabdocs}" -Fc > "$OUT_FILE"

echo "==> Pruning backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -type f -name 'collabdocs_*.dump' -mtime "+${RETENTION_DAYS}" -delete

echo "==> Backup complete: $(du -h "$OUT_FILE" | cut -f1)"
