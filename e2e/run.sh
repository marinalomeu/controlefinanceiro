#!/usr/bin/env bash
# Teste ponta a ponta completo: banco descartável + build + Worker real (wrangler dev, workerd)
# + navegador. Requer Postgres (variáveis PG*) e Playwright com Chromium disponível.
set -euo pipefail
cd "$(dirname "$0")/.."

DB="${E2E_DB_NAME:-controlefinanceiro_e2e}"
PORT="${E2E_PORT:-8787}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)
export E2E_DATABASE_URL="postgresql://${PGUSER}:${PGPASSWORD}@${PGHOST:-localhost}:${PGPORT:-5432}/${DB}"
export E2E_BOOTSTRAP_SECRET='codigo-de-configuracao-ficticio'
export APP_URL="http://localhost:${PORT}"
export WRANGLER_SEND_METRICS=false

LOG="$(mktemp)"
cleanup() {
  [[ -n "${WORKER_PID:-}" ]] && kill "$WORKER_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT

PGDATABASE=postgres "${PSQL[@]}" -c "drop database if exists \"$DB\" with (force)" -c "create database \"$DB\""
DATABASE_URL="$E2E_DATABASE_URL" bash scripts/db-migrate.sh >/dev/null
npm run -s build >/dev/null

node_modules/.bin/wrangler dev --port "$PORT" --log-level warn \
  --var "DATABASE_URL:$E2E_DATABASE_URL" --var "BOOTSTRAP_SECRET:$E2E_BOOTSTRAP_SECRET" \
  >"$LOG" 2>&1 &
WORKER_PID=$!

for _ in $(seq 1 60); do
  curl -sf "$APP_URL/api/auth/setup" >/dev/null 2>&1 && break
  sleep 1
done

node e2e/smoke.mjs || { echo "--- worker.log"; tail -30 "$LOG"; exit 1; }
