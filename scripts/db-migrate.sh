#!/usr/bin/env bash
# Aplica, em ordem, as migrations ainda não aplicadas. Cada migration roda numa transação;
# a versão é registrada em supabase_migrations.schema_migrations (mesmo formato do Supabase CLI).
# Uso: DATABASE_URL=postgres://... scripts/db-migrate.sh   (ou variáveis PG*)
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)
[[ -n "${DATABASE_URL:-}" ]] && PSQL+=("$DATABASE_URL")

"${PSQL[@]}" <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
SQL

for f in supabase/migrations/*.sql; do
  base="$(basename "$f" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  applied="$("${PSQL[@]}" -At -c "select 1 from supabase_migrations.schema_migrations where version = '$version'")"
  if [[ "$applied" == "1" ]]; then
    echo "já aplicada: $base"
    continue
  fi
  echo "aplicando:   $base"
  "${PSQL[@]}" --single-transaction \
    -f "$f" \
    -c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')"
done
