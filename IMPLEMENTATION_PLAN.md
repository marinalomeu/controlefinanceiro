# Plano de implementação

Segue o ROADMAP; cada etapa termina com lint, typecheck, testes e build verdes, commits pequenos e relatório (commits, testes, pendências, próximo passo). Decisões e dúvidas em [DECISIONS.md](DECISIONS.md).

## Estrutura do repositório

```
db/migrations/         SQL versionado (schema, RLS, funções, views)
worker/                Cloudflare Worker: API /api e login próprio
db/tests/              testes SQL (RLS, isolamento, atomicidade, saldos)
src/domain/            regras puras em TS (centavos, parcelas, ciclos de fatura, recorrência)
src/features/<módulo>/ telas, hooks e chamadas RPC por módulo
src/ui/                design system (tokens, componentes acessíveis)
e2e/                   Playwright
.github/workflows/     CI e backup
```

## Etapas

1. **Fundação** *(concluída)* — Vite/React/TS, ESLint, Prettier, Vitest, CI (lint, typecheck, test, build, testes SQL em Postgres 16). Migrations base: `owner_id`, timestamps, RLS por `auth.uid()`, `audit_events` por trigger. Login por e-mail/senha (sem tela de cadastro), rotas protegidas, `.env.example`.
2. **Núcleo financeiro** *(concluída)* — contas (PF/PJ, banco, cor, saldo inicial, arquivar), categorias/subcategorias, receitas e despesas realizadas, transferências atômicas, ajustes de saldo com motivo, view `ledger_entries` e saldos por conta. Lançamento rápido. Extrato por dia/semana/mês. Testes dos critérios de saldo e transferência.
3. **Cartão** *(concluída)* — configuração de fechamento/vencimento, compras parceladas, geração idempotente de faturas, pagamento integral único (constraint `unique(invoice_id)`), listas agrupadas por forma de pagamento, fatura expansível. *Depende de Q1–Q4.*
4. **Planejamento** *(concluída)* — previsões únicas e recorrentes (fixa/estimada, com/sem fim), ocorrências com chave única, confirmação preservando previsão, edição "só esta"/"esta e futuras", cancelamento, projeção, checklist de pendências/atrasos, checklist fiscal PJ, limites por mês com vigência e indicadores 80/100%.
5. **Reservas e metas** *(concluída)* — movimentos de reserva (guardar, retirar, rendimento manual), metas com aportes/retiradas e vínculo opcional à conta, desejos convertíveis em meta.
6. **Dashboards e UX** *(concluída)* — dashboard mensal PF/PJ, consolidado somente leitura, seletor de mês (inclusive futuro), ocultar valores global, refinamento visual e mobile.
7. **Produção** — E2E, revisão de segurança, backup criptografado + teste de restauração, provisionamento do Neon e do Cloudflare Worker (D6) (contas gratuitas criadas/autorizadas pela usuária), deploy.

## Infraestrutura (custo zero, a validar ao provisionar)

- Neon Free: 1 GB por projeto e hibernação após inatividade (acorda no primeiro acesso); backup próprio via GitHub Actions.
- Cloudflare Pages Free: hospedagem estática com HTTPS.
- GitHub Actions: minutos gratuitos para repositório privado são suficientes para CI e backup.
- Desenvolvimento e testes rodam sem nenhum serviço externo (Postgres local).
