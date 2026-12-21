#!/usr/bin/env bash
# Restaura um backup de backup.sh num banco SEM dados e com as migrations já aplicadas
# (rode scripts/db-migrate.sh antes). Recusa bancos que já tenham dados ou usuárias.
# Tudo numa transação: ou restaura inteiro, ou nada muda. Depois confere o manifesto.
#
# Uso: DATABASE_URL=postgres://... BACKUP_PASSPHRASE=... scripts/restore.sh ARQUIVO.tar.gz.gpg
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
: "${BACKUP_PASSPHRASE:?defina BACKUP_PASSPHRASE}"
file="${1:?informe o arquivo de backup}"
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc "$DATABASE_URL")

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$file" \
  3<<<"$BACKUP_PASSPHRASE" | tar -C "$work" -xzf -

mapfile -t tables < <("${PSQL[@]}" -At -c "
  select format('%I.%I', schemaname, tablename) from pg_tables
  where schemaname = 'public'
     or (schemaname = 'auth' and tablename in ('users', 'identities'))")
for t in "${tables[@]}"; do
  if [[ "$("${PSQL[@]}" -At -c "select exists (select 1 from $t)")" == "t" ]]; then
    echo "Destino já tem dados em $t. Restaure num banco novo, só com as migrations." >&2
    exit 1
  fi
done

# O schema do destino precisa ser o do backup ou mais novo (migrations só acrescentam).
backup_schema="$(sed -n 's/^schema=//p' "$work/manifesto.txt")"
target_schema="$("${PSQL[@]}" -At -c "select coalesce(max(version), '') from supabase_migrations.schema_migrations")"
if [[ "$target_schema" < "$backup_schema" ]]; then
  echo "Schema do destino ($target_schema) é anterior ao do backup ($backup_schema). Rode db-migrate.sh." >&2
  exit 1
fi

# pg_dump 17+ grava "SET transaction_timeout" (só de sessão, 0 = desligado), que servidores
# anteriores ao 17 não reconhecem: a linha é descartada para restaurar em qualquer versão.
sed -i '/^SET transaction_timeout = /d' "$work/dados.sql"

# replica: triggers e chaves estrangeiras não disparam durante a carga (ordem livre, sem
# auditoria duplicada); os dados já foram validados quando gravados na origem.
"${PSQL[@]}" --single-transaction \
  -c "set session_replication_role = replica" \
  -f "$work/dados.sql" >/dev/null

# Confere linhas por tabela contra o manifesto.
status=0
while IFS='=' read -r key expected; do
  [[ "$key" == linhas\ * ]] || continue
  table="${key#linhas }"
  got="$("${PSQL[@]}" -At -c "select count(*) from $table")"
  if [[ "$got" != "$expected" ]]; then
    echo "DIVERGÊNCIA $table: esperado $expected, restaurado $got" >&2
    status=1
  fi
done < "$work/manifesto.txt"
[[ $status -eq 0 ]] && echo "restauração conferida: $(grep -c '^linhas ' "$work/manifesto.txt") tabelas, $(grep '^gerado_em=' "$work/manifesto.txt")"
exit $status
