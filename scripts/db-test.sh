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

bash scripts/db-migrate.sh
"${PSQL[@]}" -f db/tests/support/helpers.sql

failed=0
for f in db/tests/*.test.sql; do
  if "${PSQL[@]}" -f "$f" >/dev/null 2>"/tmp/db-test-$$.err"; then
    echo "ok   $f"
  else
    echo "FAIL $f"; sed 's/^/     /' "/tmp/db-test-$$.err"; failed=1
  fi
done
rm -f "/tmp/db-test-$$.err"

# Como no Neon: as migrations também precisam funcionar com um dono sem superusuário
# (só CREATEROLE), que depois consegue agir como authenticated.
export PGDATABASE=postgres
"${PSQL[@]}" -c "drop database if exists \"$DB\" with (force)"
"${PSQL[@]}" -c "drop database if exists cf_owner_test with (force)"
"${PSQL[@]}" -c "drop role if exists cf_owner_test" 2>/dev/null || true
"${PSQL[@]}" -c "create role cf_owner_test login createrole password 'teste-local'" \
  -c "create database cf_owner_test owner cf_owner_test"
# Papéis são do servidor inteiro e já existem aqui (outros bancos de teste); num projeto Neon
# novo a própria migration os cria e se concede authenticated (verificado à parte).
"${PSQL[@]}" -c "grant anon, authenticated to cf_owner_test"
owner_url="postgresql://cf_owner_test:teste-local@${PGHOST:-localhost}:${PGPORT:-5432}/cf_owner_test"
if DATABASE_URL="$owner_url" bash scripts/db-migrate.sh >/dev/null && "${PSQL[@]}" "$owner_url" -c "
  begin; select set_config('role', 'authenticated', true);
  do \$\$ begin
    perform 1 from public.accounts;
    begin perform 1 from auth.users; raise exception 'authenticated leu auth.users';
    exception when insufficient_privilege then null; end;
  end \$\$; commit;" >/dev/null; then
  echo "ok   migrations com dono sem superusuário (como no Neon)"
else
  echo "FAIL migrations com dono sem superusuário"; failed=1
fi
"${PSQL[@]}" -c "drop database if exists cf_owner_test with (force)"
exit $failed
