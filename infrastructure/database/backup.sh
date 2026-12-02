COMPOSE_ARGS=(-f docker-compose.yml)
if [[ -f docker-compose.drives.yml ]]; then
  COMPOSE_ARGS+=(-f docker-compose.drives.yml)
fi
compose() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"

RUNNING_SERVICES="$(compose ps --status running --services)"
API_WAS_RUNNING=false
WORKER_WAS_RUNNING=false
AUDIO_ENGINE_WAS_RUNNING=false
if printf '%s\n' "$RUNNING_SERVICES" | grep -Fxq api; then API_WAS_RUNNING=true; fi
if printf '%s\n' "$RUNNING_SERVICES" | grep -Fxq worker; then WORKER_WAS_RUNNING=true; fi
if printf '%s\n' "$RUNNING_SERVICES" | grep -Fxq audio-engine; then AUDIO_ENGINE_WAS_RUNNING=true; fi

restore_services() {
  if [ "$API_WAS_RUNNING" = true ]; then compose start api; fi
  if [ "$WORKER_WAS_RUNNING" = true ]; then compose start worker; fi
  if [ "$AUDIO_ENGINE_WAS_RUNNING" = true ]; then compose start audio-engine; fi
}
trap restore_services EXIT

echo "[Yimzo Backup] Pausing API, worker and audio engine for a consistent snapshot..."
compose stop --timeout 1800 api worker audio-engine

echo "[Yimzo Backup] Dumping PostgreSQL database..."
compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$BACKUP_DIR/yimzo_db_${TIMESTAMP}.dump"

echo "[Yimzo Backup] Archiving persistent /data..."
compose run --rm -T --no-deps --entrypoint tar api -czf - -C /data . > "$BACKUP_DIR/yimzo_data_${TIMESTAMP}.tar.gz"

echo "[Yimzo Backup] Archiving media library /media..."
compose run --rm -T --no-deps --entrypoint tar api -czf - -C /media . > "$BACKUP_DIR/yimzo_media_${TIMESTAMP}.tar.gz"

echo "[Yimzo Backup] Completed:"
ls -lh "$BACKUP_DIR/yimzo_db_${TIMESTAMP}.dump" "$BACKUP_DIR/yimzo_data_${TIMESTAMP}.tar.gz" "$BACKUP_DIR/yimzo_media_${TIMESTAMP}.tar.gz"
