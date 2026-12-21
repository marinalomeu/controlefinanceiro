# Controle Financeiro
Sistema pessoal privado de controle e planejamento financeiro PF/PJ.

## Documentação
- [PRD](PRD.md)
- [Regras de negócio](BUSINESS_RULES.md)
- [Arquitetura proposta](ARCHITECTURE.md)
- [Banco de dados](DATABASE.md)
- [UI/UX](UI_UX.md)
- [Roadmap](ROADMAP.md)
- [Critérios de aceite](ACCEPTANCE_CRITERIA.md)
- [Instruções Claude](CLAUDE.md)
- [Handover](HANDOVER.md)
- [Plano de implementação](IMPLEMENTATION_PLAN.md)
- [Decisões e pendências](DECISIONS.md)
- [Publicação, backup e restauração](DEPLOY.md)

Status: etapas 1 a 6 implementadas e testadas; etapa 7 preparada (segurança, backup e roteiro de publicação). Nenhuma infraestrutura foi provisionada.

## Desenvolvimento

Requisitos: Node 22+ e, para os testes de banco/API/E2E, Postgres (16 ou 17) acessível via variáveis `PG*`.

```bash
npm install
npm run build
# app + API locais (workerd), apontando para um Postgres com as migrations aplicadas:
npx wrangler dev --var DATABASE_URL:postgresql://... --var BOOTSTRAP_SECRET:codigo-local
```

Verificações (as mesmas da CI):

```bash
npm run lint && npm run typecheck && npm test && npm run build
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:db
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:worker   # API do Worker
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:e2e      # ponta a ponta
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:backup   # backup + restauração
```

- `db/migrations/`: schema versionado, aplicado em ordem por `scripts/db-migrate.sh`.
- `worker/`: Cloudflare Worker: login próprio (`auth.ts`), operações de dados (`ops.ts`) e entrega do app.
- `scripts/backup.sh` / `scripts/restore.sh`: backup criptografado e restauração conferida (ver DEPLOY.md).
- `db/tests/`: testes SQL (RLS, isolamento, auditoria), executados contra um banco descartável.
- `e2e/`: teste ponta a ponta (Worker real via `wrangler dev` + Postgres + navegador).
- `src/domain/`: regras puras (centavos, datas) com testes unitários.
- `public/_headers`: cabeçalhos de segurança (CSP etc.) aplicados pelo Worker às páginas.
