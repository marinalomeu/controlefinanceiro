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

Requisitos: Node 22+ e, para os testes de banco, Postgres 16 acessível via variáveis `PG*`.

```bash
npm install
cp .env.example .env.local   # preencher com o projeto Supabase
npm run dev
```

Verificações (as mesmas da CI):

```bash
npm run lint && npm run typecheck && npm test && npm run build
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:db
POSTGREST_BIN=/caminho/postgrest PGHOST=... npm run test:e2e   # ponta a ponta
PGHOST=localhost PGUSER=postgres PGPASSWORD=... npm run test:backup   # backup + restauração
```

- `supabase/migrations/`: schema versionado, aplicado em ordem por `scripts/db-migrate.sh`.
- `scripts/backup.sh` / `scripts/restore.sh`: backup criptografado e restauração conferida (ver DEPLOY.md).
- `supabase/tests/`: testes SQL (RLS, isolamento, auditoria), executados contra um banco descartável com um stub mínimo do Supabase (`supabase/tests/support/`).
- `e2e/`: teste ponta a ponta (app + PostgREST + Postgres, Auth simulado).
- `src/domain/`: regras puras (centavos, datas) com testes unitários.
- `public/_headers` e `public/_redirects`: cabeçalhos de segurança e fallback de SPA para o Cloudflare Pages.
