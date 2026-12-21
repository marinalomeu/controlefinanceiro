#!/usr/bin/env bash
# Sobe um backend local descartável para testes ponta a ponta:
# Postgres (stub do Supabase + migrations) e PostgREST com JWT de teste.
# Uso: PGHOST=... PGUSER=... PGPASSWORD=... POSTGREST_BIN=/caminho/postgrest e2e/stack.sh
set -euo pipefail
cd "$(dirname "$0")/.."

DB="${E2E_DB_NAME:-controlefinanceiro_e2e}"
: "${POSTGREST_BIN:?defina POSTGREST_BIN}"
export E2E_JWT_SECRET="${E2E_JWT_SECRET:-segredo-de-teste-local-com-32-caracteres-ou-mais}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

PGDATABASE=postgres "${PSQL[@]}" -c "drop database if exists \"$DB\" with (force)" -c "create database \"$DB\""
export PGDATABASE="$DB"
"${PSQL[@]}" -f supabase/tests/support/supabase_stub.sql
for f in supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
"${PSQL[@]}" <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit password 'authenticator';
  end if;
end $$;
grant anon, authenticated to authenticator;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'marina@exemplo.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'intrusa@exemplo.test');
SQL

cat > /tmp/postgrest-e2e.conf <<CONF
db-uri = "postgres://authenticator:authenticator@${PGHOST:-localhost}:${PGPORT:-5432}/${DB}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "${E2E_JWT_SECRET}"
server-port = 3000
CONF
exec "$POSTGREST_BIN" /tmp/postgrest-e2e.conf
