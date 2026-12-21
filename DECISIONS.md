# Decisões e pendências

Registro de decisões técnicas, premissas adotadas e dúvidas abertas. Requisitos acordados (PRD, regras, critérios) continuam sendo a fonte de verdade; itens marcados como **premissa** podem ser revistos pela usuária.

## Decisões técnicas (adotadas)

| # | Decisão | Motivo |
|---|---------|--------|
| T1 | Stack da proposta mantida: React + TypeScript + Vite (SPA), Supabase (Postgres + Auth), Cloudflare Pages, GitHub Actions. | Atende ao escopo com custo recorrente zero nos planos gratuitos; nenhuma alternativa se justifica. |
| T2 | Movimentos de linha única (receita, despesa, transferência, ajuste) são gravados direto na tabela, com RLS, grants por coluna, constraints e triggers de validação no mesmo commit; operações compostas (pagamento de fatura, confirmação de previsão, aporte em meta etc.) usam funções SQL transacionais. Exclusão física não é concedida ao cliente. | Atomicidade e validação no banco, sem duplicar regras em RPCs triviais. |
| T3 | Saldos derivados de uma view canônica de livro-razão (`ledger_entries`): saldo inicial, receitas/despesas realizadas, pernas de transferência, pagamentos de fatura, movimentos de reserva e ajustes. Nada de saldo armazenado editável. | Evita dupla contabilização e garante recálculo consistente. |
| T4 | Valores `bigint` em centavos; divisão de parcelas com resto distribuído nas primeiras parcelas (soma exata). | Regra de negócio. |
| T5 | "Hoje" calculado em `America/Sao_Paulo`; status "atrasado" é derivado, nunca gravado. | Regra de negócio. |
| T6 | Exclusão sempre lógica (`deleted_at`) + `audit_events` gravado por trigger com before/after. | Histórico preservado. |
| T7 | Testes: Vitest (lógica de domínio e UI), testes SQL contra Postgres 16 local com schema `auth` simulado (RLS, isolamento, atomicidade), Playwright para fluxos principais. | Executáveis em CI sem serviços pagos. |
| T8 | Backup: `pg_dump` agendado via GitHub Actions, criptografado antes de armazenar como artefato privado; restauração testada em Postgres local. Frequência/retenção a confirmar na etapa 7. | Plano gratuito do Supabase não oferece backup baixável. |
| T9 | Preferência "ocultar valores" fica no navegador (não é dado financeiro). | Não conflita com "localStorage não é fonte de verdade". |
| T10 | Privilégios padrão revogados para `anon`/`authenticated` (tabelas e funções); cada objeto concede explicitamente. Teste SQL garante RLS + política + `owner_id` em toda tabela de `public` e nenhum acesso de `anon`. | Defesa em profundidade além do RLS. |
| T11 | Cadastro público desabilitado no Auth (`supabase/config.toml` e painel em produção); usuária criada manualmente no painel. Login com mensagem genérica de erro. | Requisito de acesso privado. |
| T13 | Ids gerados no cliente (UUID) para inserções: um reenvio após falha de rede reutiliza o mesmo id e não duplica o lançamento. | Idempotência sem tabela extra. |
| T14 | Teste ponta a ponta (`e2e/`) roda o app real contra PostgREST + Postgres com as migrations; o Auth é simulado com JWT de teste. Roda na CI. | Valida consultas, RLS e fluxos sem depender de serviço externo. |
| T15 | Campos de formulário usam rótulo associado por id (componente `Field`). | Leitores de tela anunciam só o rótulo. |
| T12 | Cabeçalhos de segurança (CSP restrita, `frame-ancestors 'none'`, `noindex`) via `public/_headers`. | Hardening sem custo. |

## Premissas adotadas (revisáveis)

- P1. Limite mensal definido na categoria principal e consome também os gastos das subcategorias. Não acumula saldo entre meses.
- P2. Transferências próprias são registradas apenas como realizadas na V1 (sem transferência planejada/recorrente).
- P3. Forma de pagamento "crédito" no lançamento rápido cria uma compra no cartão (não uma despesa de conta).
- P4. Previsões/recorrências podem ter forma "crédito": ao confirmar, geram a compra no cartão.
- P5. A projeção de saldo inclui as faturas em aberto pelo vencimento (debitadas da conta padrão de pagamento), além das receitas/despesas previstas.
- P6. Dia de fechamento/vencimento inexistente no mês (ex.: 31 em fevereiro) usa o último dia do mês.
- P7. Fatura fechada e não paga ainda aceita lançamentos atrasados; o pagamento deve ser igual ao total no momento do pagamento. Após pago, a fatura é travada.
- P8. Compras com parcela em fatura já paga não podem ser editadas/excluídas na V1 (estorno/crédito no cartão fora do escopo).
- P9. Alterar fechamento/vencimento do cartão vale apenas para faturas ainda não geradas.
- P11. Saldo pode ficar negativo (ex.: cheque especial); o sistema não bloqueia, apenas mostra.
- P12. Movimento realizado não pode ter data futura nem anterior à data do saldo inicial da conta; futuro é planejamento (etapa 4).
- P13. Conta e categoria arquivadas continuam no histórico e nos saldos, mas não recebem novos lançamentos. O ambiente (PF/PJ) de conta e categoria não muda após criada.
- P14. Ajuste de saldo não é editável: exclui-se e registra-se outro (ambos auditados).
- P10. Valor movido para reserva não pode exceder o disponível; retirada não pode exceder o reservado da conta/meta.

## Pendências que afetam cálculos (aguardando a usuária)

- Q1. O cartão de crédito pertence ao ambiente PF ou PJ?
- Q2. Competência das compras no cartão (para categorias e limites): mês de vencimento da fatura de cada parcela, ou mês da compra (1ª parcela) + meses seguintes?
- Q3. Compra realizada no dia do fechamento: entra na fatura que fecha ou na seguinte?
- Q4. Compra lançada depois que a fatura de destino já foi paga: vai para a próxima fatura em aberto (preservando a data da compra) ou é bloqueada?
- Q5 (etapa 7). Frequência e retenção dos backups.
