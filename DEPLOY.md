# Publicação, backup e restauração

Roteiro para colocar o sistema no ar sem custo recorrente. **Nada aqui foi executado:** as
contas são criadas pela Marina e a publicação só acontece com autorização dela. Os nomes de
menus dos painéis podem mudar; o objetivo de cada passo é o que vale.

Nenhuma senha ou chave deve ser colada em chat, e-mail ou arquivo do repositório. Os
segredos ficam no gerenciador de senhas e nos campos de segredo do GitHub/Cloudflare.

## 1. Supabase (plano Free)

1. Na **conta Supabase pessoal da Marina** (não a do gerenciador de projetos), criar o projeto: região **South America (São Paulo)**; senha do banco longa e aleatória
   (guardar no gerenciador de senhas).
2. **Auth → Sign In / Providers**: manter e-mail/senha ativo e **desativar novos cadastros**
   ("Allow new users to sign up" desligado).
3. **Auth → Users → Add user**: criar a usuária com e-mail e senha (marcar como confirmada).
4. **Auth → URL Configuration**: Site URL = endereço do Cloudflare Pages (passo 3).
5. **Project Settings → API**: anotar *Project URL* e a chave *anon/publishable*. Essa chave é
   pública por natureza (vai no navegador); quem protege os dados é o RLS. A chave
   *service_role/secret* **nunca** vai para o app nem para o repositório.
6. **Connect → Session pooler**: copiar a URI de conexão (com a senha do banco). É a usada pelo
   GitHub Actions (que não tem IPv6 para a conexão direta).

## 2. GitHub (segredos do repositório)

Settings → Secrets and variables → Actions → *New repository secret*:

| Segredo | Conteúdo |
| --- | --- |
| `SUPABASE_DB_URL` | URI do session pooler (passo 1.6) |
| `BACKUP_PASSPHRASE` | senha longa e aleatória só para os backups; **guardar cópia no gerenciador de senhas** — sem ela nenhum backup pode ser aberto |

Depois: Actions → **Migrations em produção** → *Run workflow* → digitar `APLICAR`. As
migrations são aplicadas em ordem, cada uma numa transação, e ficam registradas
(`supabase_migrations.schema_migrations`); rodar de novo só aplica as pendentes.

## 3. Cloudflare Pages (plano Free)

1. Workers & Pages → Create → Pages → **Connect to Git** → autorizar o app da Cloudflare só
   neste repositório.
2. Branch de produção: `main`. Build: `npm run build`. Saída: `dist`.
3. Variáveis de ambiente (produção): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (passo 1.5)
   e `NODE_VERSION=22`.
4. `public/_headers` (CSP, anti-iframe, noindex) e `public/_redirects` (rotas da SPA) são
   aplicados automaticamente.

## 4. Conferência depois de publicar

- Abrir o endereço em aba anônima: só aparece o login; não há cadastro.
- Entrar com a usuária criada; cadastrar uma conta de teste e excluí-la.
- Senha errada mostra mensagem genérica.
- Actions → **Backup** → *Run workflow*: o artefato `backup-…` aparece no resumo da execução.

## Backup

- Workflow `Backup` (`.github/workflows/backup.yml`): `pg_dump` dos dados (todas as tabelas
  de `public` + usuárias do Auth), compactado e **criptografado com AES-256** (`gpg`, senha
  `BACKUP_PASSPHRASE`) antes de sair do runner. Guardado como artefato privado do repositório.
- Fica inativo, só com um aviso, enquanto os segredos não existirem.
- Frequência e retenção: **diário, guardando 90 dias** (máximo de artefatos no GitHub),
  confirmado pela Marina (D5 em DECISIONS.md).
- A cada push, a CI recria tudo do zero com dados fictícios, faz o backup, restaura num banco
  novo e compara saldos, faturas, metas, previsões, limites, auditoria e extrato
  (`npm run test:backup`).

## Restauração (desastre)

1. Criar um projeto Supabase novo (passo 1, **sem** criar usuária: ela vem do backup).
2. Aplicar as migrations: `DATABASE_URL='<uri>' bash scripts/db-migrate.sh`.
3. Baixar o artefato do backup desejado (Actions → execução → Artifacts) e extrair o `.gpg`.
4. `DATABASE_URL='<uri>' BACKUP_PASSPHRASE='<senha>' bash scripts/restore.sh arquivo.tar.gz.gpg`
   - roda numa única transação: restaura tudo ou nada;
   - recusa banco que já tenha dados ou schema mais antigo que o do backup;
   - confere, tabela por tabela, a quantidade de linhas com o manifesto do backup.
5. Apontar o Cloudflare Pages para o novo projeto (variáveis do passo 3.3) e entrar com a
   mesma senha de antes.

## Limites dos planos gratuitos (conferir na criação)

- Supabase Free: projeto pausa após um período sem uso (reativa pelo painel, sem perda de
  dados); limite de tamanho do banco folgado para uso pessoal; sem backup baixável (por isso
  o backup próprio).
- GitHub: artefatos ficam no máximo 90 dias; minutos de Actions gratuitos são suficientes
  para CI + um backup diário.
- Cloudflare Pages: hospedagem estática com HTTPS; builds gratuitos suficientes.
