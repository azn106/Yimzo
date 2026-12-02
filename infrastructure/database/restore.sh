COMPOSE_ARGS=(-f docker-compose.yml)
if [[ -f docker-compose.drives.yml ]]; then
  COMPOSE_ARGS+=(-f docker-compose.drives.yml)
fi
compose() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

#!/usr/bin/env bash
set -euo pipefail

DUMP_FILE="${1:?Usage: restore.sh <database.dump> [data.tar.gz] [media.tar.gz]}"
DATA_ARCHIVE="${2:-}"
MEDIA_ARCHIVE="${3:-}"

[[ -f "$DUMP_FILE" ]] || { echo "Database dump not found: $DUMP_FILE" >&2; exit 1; }
[[ -z "$DATA_ARCHIVE" || -f "$DATA_ARCHIVE" ]] || { echo "Data archive not found: $DATA_ARCHIVE" >&2; exit 1; }
[[ -z "$MEDIA_ARCHIVE" || -f "$MEDIA_ARCHIVE" ]] || { echo "Media archive not found: $MEDIA_ARCHIVE" >&2; exit 1; }

echo "[Yimzo Restore] This replaces PostgreSQL and overlays any supplied /data and /media archives."
echo "[Yimzo Restore] Existing files not present in the archives are NOT deleted."
read -r -p 'Type RESTORE to continue: ' CONFIRM
[[ "$CONFIRM" == "RESTORE" ]] || { echo "Restore cancelled."; exit 1; }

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

echo "[Yimzo Restore] Pausing API, worker and audio engine..."
compose stop --timeout 1800 api worker audio-engine

echo "[Yimzo Restore] Restoring PostgreSQL from $DUMP_FILE..."
cat "$DUMP_FILE" | compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges --exit-on-error --single-transaction'

if [[ -n "$DATA_ARCHIVE" ]]; then
  echo "[Yimzo Restore] Overlaying persistent /data..."
  cat "$DATA_ARCHIVE" | compose run --rm -T --no-deps --entrypoint tar api -xzf - -C /data
fi

if [[ -n "$MEDIA_ARCHIVE" ]]; then
  echo "[Yimzo Restore] Overlaying media library /media..."
  cat "$MEDIA_ARCHIVE" | compose run --rm -T --no-deps --entrypoint tar api -xzf - -C /media
fi

echo "[Yimzo Restore] Restore completed."
