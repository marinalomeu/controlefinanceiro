#!/usr/bin/env bash
# Aplica as migrations num banco Postgres descartável e executa os testes SQL.
# Requer Postgres 16 acessível via variáveis PG* (PGHOST, PGUSER, PGPASSWORD, PGPORT).
set -euo pipefail

cd "$(dirname "$0")/.."
DB="${TEST_DB_NAME:-controlefinanceiro_test}"
export PGDATABASE=postgres
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

"${PSQL[@]}" -c "drop database if exists \"$DB\" with (force)"
"${PSQL[@]}" -c "create database \"$DB\""
export PGDATABASE="$DB"

"${PSQL[@]}" -f supabase/tests/support/supabase_stub.sql
for f in supabase/migrations/*.sql; do
  echo "migration: $f"
  "${PSQL[@]}" -f "$f"
done
"${PSQL[@]}" -f supabase/tests/support/helpers.sql

failed=0
for f in supabase/tests/*.test.sql; do
  if "${PSQL[@]}" -f "$f" >/dev/null 2>"/tmp/db-test-$$.err"; then
    echo "ok   $f"
  else
    echo "FAIL $f"; sed 's/^/     /' "/tmp/db-test-$$.err"; failed=1
  fi
done
rm -f "/tmp/db-test-$$.err"

export PGDATABASE=postgres
"${PSQL[@]}" -c "drop database if exists \"$DB\" with (force)"
exit $failed
