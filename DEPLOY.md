# Publicação, backup e restauração

Este roteiro coloca o sistema no ar sem custo recorrente, com a **mesma stack do gerenciador de
projetos**:

- banco Postgres no **Neon Free**;
- app e API num **Cloudflare Worker**.

**Nada aqui foi executado.** A Marina cria os recursos nas contas dela, e a publicação só
acontece com a autorização dela. Os nomes dos menus dos painéis podem mudar; o que vale é o
objetivo de cada passo.

Nenhuma senha ou chave deve ser colada em chat, e-mail ou arquivo do repositório. Os segredos
ficam no gerenciador de senhas e nos campos de segredo do GitHub e da Cloudflare.

## 1. Neon (plano Free)

1. Na conta Neon, crie um **projeto novo e separado** do gerenciador:
   - nome: `controlefinanceiro`;
   - região: **AWS South America (São Paulo)**;
   - Postgres 17.

   O plano gratuito permite vários projetos, cada um com o próprio limite de armazenamento e
   de uso. Os dados financeiros não se misturam com os do gerenciador.
2. Em **Connect**, copie a URI de conexão **direta** (desligue *Connection pooling*). Ela tem
   este formato: `postgresql://usuario:senha@ep-…sa-east-1.aws.neon.tech/neondb?sslmode=require`.

   Essa mesma URI serve para o Worker, para as migrations e para o backup. Guarde-a no
   gerenciador de senhas.

## 2. GitHub (segredos do repositório)

Em Settings → Secrets and variables → Actions → *New repository secret*, crie:

| Segredo | Conteúdo |
| --- | --- |
| `DATABASE_URL` | a URI do passo 1.2 |
| `BACKUP_PASSPHRASE` | senha longa e aleatória, só para os backups. **Guarde uma cópia no gerenciador de senhas**: sem ela nenhum backup pode ser aberto |

Depois, em Actions → **Migrations em produção** → *Run workflow*, digite `APLICAR`.

- As migrations são aplicadas em ordem, cada uma numa transação, e ficam registradas em
  `app_migrations.schema_migrations`.
- Rodar de novo aplica só as pendentes.

## 3. Cloudflare Worker (plano Free)

1. Em Workers & Pages → Create → **Import a repository** (Workers Builds), autorize o app da
   Cloudflare só neste repositório.
2. Use estas configurações:
   - nome do Worker: `controlefinanceiro` (igual ao `wrangler.jsonc`);
   - branch de produção: `main`;
   - comando de build: `npm run build`;
   - comando de deploy: `npx wrangler deploy`.
3. Em Settings → **Variables and Secrets** do Worker, crie como *Secret*:
   - `DATABASE_URL`: a mesma URI do passo 1.2;
   - `BOOTSTRAP_SECRET`: um código longo e aleatório, só para o primeiro acesso.
4. Tudo sai do mesmo Worker:
   - o app (pasta `dist/`, com os cabeçalhos de `public/_headers`: CSP, anti-iframe e noindex);
   - a API em `/api/*`.
5. Publicação automática pelo Deploy Hook (o push no `main` não estava disparando o build):
   - em Settings → Builds → **Deploy Hooks** → Add, nome `github`, branch `main`; copie a URL;
   - no GitHub, crie o segredo de repositório `CLOUDFLARE_DEPLOY_HOOK` com essa URL (ela
     publica o app: trate como senha);
   - o workflow "Publicar no Cloudflare" chama o hook quando o CI passa no `main`, e também
     pode ser rodado à mão em Actions.

## 4. Primeiro acesso

1. Abra `https://<endereço do Worker>/primeiro-acesso`.
2. Informe o `BOOTSTRAP_SECRET`, o seu e-mail e uma senha com **pelo menos 12 caracteres**.
3. A usuária é criada e o login acontece em seguida. O primeiro acesso então se desliga sozinho,
   porque só funciona enquanto não existe usuária.
4. Depois disso, apague o `BOOTSTRAP_SECRET` do Worker. Ele não é mais necessário.

A senha nunca fica gravada em texto, só como hash PBKDF2. A sessão dura 14 dias, num cookie
`HttpOnly`, `Secure` e `SameSite=Strict`.

## 5. Conferência depois de publicar

- Abra o endereço numa aba anônima: aparece só o login, sem opção de cadastro.
- Entre, cadastre uma conta de teste e exclua essa conta.
- Saia e erre a senha: a mensagem é genérica. Depois de 5 erros seguidos, o login fica bloqueado
  por 15 minutos.
- Em Actions → **Backup** → *Run workflow*, o artefato `backup-…` aparece no resumo da execução.

## Backup

- O workflow `Backup` (`.github/workflows/backup.yml`) roda o `pg_dump` dos dados:
  - todas as tabelas de `public`, mais `auth.users`;
  - sessões e tentativas de login ficam de fora, porque são descartáveis.
- O arquivo é compactado e **criptografado com AES-256** (`gpg`, senha `BACKUP_PASSPHRASE`)
  antes de sair do runner, e fica guardado como artefato privado do repositório.
- Enquanto os segredos não existirem, o workflow fica inativo e só registra um aviso.
- Frequência e retenção: **diário, guardando 90 dias** (D5 em DECISIONS.md).
- A cada push, a CI recria tudo do zero com dados fictícios, faz o backup, restaura num banco novo
  e compara os resultados (`npm run test:backup`).

## Restauração (desastre)

1. Crie um projeto Neon novo (passo 1) e aplique as migrations:
   `DATABASE_URL='<uri>' bash scripts/db-migrate.sh`.
2. Baixe o artefato do backup desejado (Actions → execução → Artifacts) e extraia o `.gpg`.
3. Rode `DATABASE_URL='<uri>' BACKUP_PASSPHRASE='<senha>' bash scripts/restore.sh arquivo.tar.gz.gpg`.
   O script:
   - roda numa única transação: restaura tudo ou nada;
   - recusa um banco que já tenha dados ou um schema mais antigo que o do backup;
   - confere, tabela por tabela, a quantidade de linhas contra o manifesto.
4. Troque o `DATABASE_URL` do Worker pela URI nova. O login volta com a mesma senha de antes
   (ela vem do backup) e sem precisar do primeiro acesso.

**Ensaio recomendado uma vez depois de publicar:** restaurar o backup mais recente num projeto
Neon de teste. A restauração desliga triggers durante a carga (`session_replication_role`), e
o ensaio confirma que o papel dono do Neon tem essa permissão.

## Limites dos planos gratuitos (conferir na criação)

- **Neon Free:**
  - armazenamento de 1 GB por projeto, folgado para uso pessoal;
  - horas de computação mensais por projeto;
  - o banco hiberna após alguns minutos sem uso e acorda no primeiro acesso, com um pequeno atraso.
- **Cloudflare Workers Free:** cota diária de pedidos, muito acima do uso de uma pessoa.
- **GitHub:**
  - artefatos ficam no máximo 90 dias;
  - os minutos gratuitos de Actions bastam para a CI e um backup diário.
