#!/usr/bin/env bash
# Demonstra que o backup é restaurável: cria dados fictícios num banco, faz o backup
# criptografado, restaura num banco novo e compara o resultado financeiro.
# Requer Postgres local (variáveis PG*), pg_dump e gpg.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC=cf_backup_origem
DST=cf_backup_destino
PSQL=(psql -X -q -v ON_ERROR_STOP=1 --no-psqlrc)
work="$(mktemp -d)"
cleanup() {
  rm -rf "$work"
  PGDATABASE=postgres "${PSQL[@]}" -c "drop database if exists $SRC with (force)" \
    -c "drop database if exists $DST with (force)" >/dev/null
}
trap cleanup EXIT
url() { echo "postgresql://${PGUSER}:${PGPASSWORD}@${PGHOST:-localhost}:${PGPORT:-5432}/$1"; }
check() { if eval "$1"; then echo "ok   $2"; else echo "FAIL $2"; exit 1; fi; }

for db in $SRC $DST; do
  PGDATABASE=postgres "${PSQL[@]}" -c "drop database if exists $db with (force)" -c "create database $db"
  PGDATABASE=$db "${PSQL[@]}" -f supabase/tests/support/supabase_stub.sql
  DATABASE_URL="$(url $db)" bash scripts/db-migrate.sh >/dev/null
done
PGDATABASE=$SRC "${PSQL[@]}" -f supabase/tests/support/helpers.sql
PGDATABASE=$SRC "${PSQL[@]}" -f supabase/tests/backup/seed.sql >/dev/null
PGDATABASE=$SRC "${PSQL[@]}" -f supabase/tests/backup/fingerprint.sql > "$work/antes.txt"

export BACKUP_PASSPHRASE='senha-de-backup-ficticia-para-teste'
file="$(DATABASE_URL="$(url $SRC)" bash scripts/backup.sh "$work/out")"
check "[[ -s '$file' ]]" "backup gerado ($(du -h "$file" | cut -f1))"
check "! gzip -dc '$file' >/dev/null 2>&1 && ! grep -aq 'Inter PF' '$file'" "arquivo criptografado (sem texto legível)"
check "! BACKUP_PASSPHRASE=errada DATABASE_URL='$(url $DST)' bash scripts/restore.sh '$file' 2>/dev/null" \
  "senha errada não restaura"

DATABASE_URL="$(url $DST)" bash scripts/restore.sh "$file"
PGDATABASE=$DST "${PSQL[@]}" -f supabase/tests/backup/fingerprint.sql > "$work/depois.txt"
check "diff -u '$work/antes.txt' '$work/depois.txt'" \
  "restauração idêntica: saldos, faturas, metas, previsões, limites, auditoria e extrato ($(wc -l < "$work/antes.txt") itens)"
check "! DATABASE_URL='$(url $DST)' bash scripts/restore.sh '$file' 2>/dev/null" \
  "restauração recusa banco que já tem dados"

# Depois da carga, regras e auditoria voltam a valer normalmente.
PGDATABASE=$DST "${PSQL[@]}" -f supabase/tests/support/helpers.sql
check "PGDATABASE=$DST ${PSQL[*]} -c \"select tests.login_as('00000000-0000-0000-0000-0000000000b1'); insert into public.transactions (account_id, kind, description, actual_amount, actual_date) values ('a0000000-0000-0000-0000-0000000000b1', 'receita', 'Pós-restauração', 100, '2026-12-10')\" >/dev/null" \
  "banco restaurado aceita novos lançamentos da usuária"
check "! PGDATABASE=$DST ${PSQL[*]} -c \"select tests.login_as('00000000-0000-0000-0000-0000000000b1'); insert into public.transactions (account_id, kind, description, actual_amount, actual_date) values ('a0000000-0000-0000-0000-0000000000b1', 'receita', 'Futuro', 100, public.today_sp() + 1)\" >/dev/null 2>&1" \
  "validações ativas após restaurar (data futura recusada)"
check "[[ \$(PGDATABASE=$DST ${PSQL[*]} -At -c \"select count(*) from public.audit_events where after->>'description' = 'Pós-restauração'\") == 1 ]]" \
  "auditoria ativa após restaurar"
echo "Backup e restauração demonstrados com sucesso"
