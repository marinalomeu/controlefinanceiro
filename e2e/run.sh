#!/usr/bin/env bash
# Executa o teste ponta a ponta completo: banco descartável + PostgREST + build + navegador.
# Requer: Postgres (variáveis PG*), POSTGREST_BIN e Playwright com Chromium disponível.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="$(mktemp -d)"
cleanup() {
  [[ -n "${STACK_PID:-}" ]] && kill "$STACK_PID" 2>/dev/null || true
  [[ -n "${PREVIEW_PID:-}" ]] && kill "$PREVIEW_PID" 2>/dev/null || true
  rm -rf "${OUT:?}"
}
trap cleanup EXIT

e2e/stack.sh >"$OUT/stack.log" 2>&1 &
STACK_PID=$!

VITE_SUPABASE_URL=http://supabase.test VITE_SUPABASE_ANON_KEY=anon \
  node_modules/.bin/vite build --outDir "$OUT/dist" --emptyOutDir --logLevel error
node_modules/.bin/vite preview --outDir "$OUT/dist" --port 4173 --strictPort >"$OUT/preview.log" 2>&1 &
PREVIEW_PID=$!

for _ in $(seq 1 30); do
  curl -sf http://localhost:3000/ >/dev/null 2>&1 && curl -sf http://localhost:4173/ >/dev/null 2>&1 && break
  sleep 1
done

node e2e/smoke.mjs || { echo "--- stack.log"; tail -20 "$OUT/stack.log"; exit 1; }
