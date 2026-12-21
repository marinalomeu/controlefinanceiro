#!/usr/bin/env bash
# Backup lógico dos dados (todas as tabelas de public + usuárias do Auth), criptografado.
# O schema não entra: ele está versionado nas migrations e é recriado por db-migrate.sh.
#
# Uso: DATABASE_URL=postgres://... BACKUP_PASSPHRASE=... scripts/backup.sh DIR_SAIDA
# Saída: DIR_SAIDA/controlefinanceiro-AAAAMMDDTHHMMSSZ.tar.gz.gpg (AES-256, senha simétrica).
# A senha é lida por descritor de arquivo (não aparece na lista de processos nem nos logs).
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
: "${BACKUP_PASSPHRASE:?defina BACKUP_PASSPHRASE}"
out="${1:?informe o diretório de saída}"
mkdir -p "$out"
PSQL=(psql -X -q -At -v ON_ERROR_STOP=1 --no-psqlrc "$DATABASE_URL")

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
stamp="$(date -u +%Y%m%dT%H%M%SZ)"

# Tabelas: todas de public + auth.users/auth.identities (se existirem: no Supabase, sim).
mapfile -t tables < <("${PSQL[@]}" -c "
  select format('%I.%I', schemaname, tablename) from pg_tables
  where schemaname = 'public'
     or (schemaname = 'auth' and tablename in ('users', 'identities'))
  order by schemaname, tablename")
args=()
for t in "${tables[@]}"; do args+=(--table="$t"); done

# O aviso de FK circular (subcategorias) é esperado: a restauração carrega com triggers e
# FKs suspensos (restore.sh) e confere tudo pelo manifesto.
pg_dump "$DATABASE_URL" --data-only --no-owner --no-privileges --format=plain \
  "${args[@]}" --file="$work/dados.sql" 2> >(grep -v -e 'circular foreign-key' -e 'detail: categories' -e 'hint:' >&2)

# Manifesto para conferir a restauração: linhas por tabela e versão do schema.
{
  echo "gerado_em=$stamp"
  echo "schema=$("${PSQL[@]}" -c "select coalesce(max(version), 'desconhecida') from supabase_migrations.schema_migrations" 2>/dev/null || echo desconhecida)"
  for t in "${tables[@]}"; do
    echo "linhas $t=$("${PSQL[@]}" -c "select count(*) from $t")"
  done
} > "$work/manifesto.txt"

file="$out/controlefinanceiro-$stamp.tar.gz.gpg"
tar -C "$work" -czf - dados.sql manifesto.txt |
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
    --symmetric --cipher-algo AES256 --output "$file" 3<<<"$BACKUP_PASSPHRASE"
echo "$file"
