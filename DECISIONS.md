# Decisões e pendências

Registro de decisões técnicas, premissas adotadas e dúvidas abertas. Requisitos acordados (PRD, regras, critérios) continuam sendo a fonte de verdade; itens marcados como **premissa** podem ser revistos pela usuária.

## Decisões técnicas (adotadas)

| # | Decisão | Motivo |
|---|---------|--------|
| T1 | Stack: React + TypeScript + Vite (SPA), Postgres no Neon, Cloudflare Worker (app + API `/api`), GitHub Actions. Substituiu Supabase + Cloudflare Pages a pedido da Marina (D6). | Mesma stack do gerenciador de projetos, contas já existentes, custo recorrente zero. |
| T2 | Movimentos de linha única (receita, despesa, transferência, ajuste) são gravados direto na tabela, com RLS, grants por coluna, constraints e triggers de validação no mesmo commit; operações compostas (pagamento de fatura, confirmação de previsão, aporte em meta etc.) usam funções SQL transacionais. Exclusão física não é concedida ao cliente. | Atomicidade e validação no banco, sem duplicar regras em RPCs triviais. |
| T3 | Saldos derivados de uma view canônica de livro-razão (`ledger_entries`): saldo inicial, receitas/despesas realizadas, pernas de transferência, pagamentos de fatura, movimentos de reserva e ajustes. Nada de saldo armazenado editável. | Evita dupla contabilização e garante recálculo consistente. |
| T4 | Valores `bigint` em centavos; divisão de parcelas com resto distribuído nas primeiras parcelas (soma exata). | Regra de negócio. |
| T5 | "Hoje" calculado em `America/Sao_Paulo`; status "atrasado" é derivado, nunca gravado. | Regra de negócio. |
| T6 | Exclusão sempre lógica (`deleted_at`) + `audit_events` gravado por trigger com before/after. | Histórico preservado. |
| T7 | Testes: Vitest (lógica de domínio e UI), testes SQL contra Postgres local (16/17) com as mesmas migrations de produção, inclusive com dono sem superusuário como no Neon; testes de integração da API do Worker contra Postgres real (RLS, isolamento, atomicidade), Playwright para fluxos principais. | Executáveis em CI sem serviços pagos. |
| T8 | Backup: `pg_dump` dos dados (public + `auth.users`) agendado via GitHub Actions, criptografado com AES-256 (gpg) antes de sair do runner e guardado como artefato privado; restauração numa transação, em banco novo com as migrations, conferida pelo manifesto. Demonstrado a cada push na CI. Frequência/retenção: ver Q5. | Backup baixável, criptografado e independente do provedor do banco. |
| T9 | Preferência "ocultar valores" fica no navegador (não é dado financeiro). | Não conflita com "localStorage não é fonte de verdade". |
| T10 | Privilégios padrão revogados para `anon`/`authenticated` (tabelas e funções); cada objeto concede explicitamente. Teste SQL garante RLS + política + `owner_id` em toda tabela de `public` e nenhum acesso de `anon`. | Defesa em profundidade além do RLS. |
| T11 | Login próprio no Worker (como no gerenciador): senha com hash PBKDF2-SHA256, sessão opaca (só o hash do token no banco) em cookie HttpOnly/Secure/SameSite=Strict, 14 dias, limite de 5 tentativas por e-mail e 20 por IP em 15 min, mensagem genérica. Sem cadastro: a única usuária é criada no "primeiro acesso", protegido por `BOOTSTRAP_SECRET` e desligado depois. | Requisito de acesso privado, sem serviço de Auth externo. |
| T13 | Ids gerados no cliente (UUID) para inserções: um reenvio após falha de rede reutiliza o mesmo id e não duplica o lançamento. | Idempotência sem tabela extra. |
| T14 | Teste ponta a ponta (`e2e/`) roda o Worker real (`wrangler dev`, runtime workerd) + Postgres com as migrations, com login real, primeiro acesso e a CSP servida de fato. Roda na CI. | Valida consultas, RLS e fluxos sem depender de serviço externo. |
| T15 | Campos de formulário usam rótulo associado por id (componente `Field`). | Leitores de tela anunciam só o rótulo. |
| T16 | A API do Worker executa cada operação numa transação com `role = authenticated` e `auth.uid()` = usuária da sessão: RLS, grants por coluna e triggers valem como antes. Entrada validada com zod (objetos estritos: campo fora da lista, como `owner_id`, é recusado); SQL fixo com parâmetros; escrita só com `Content-Type: application/json` e da mesma origem. Inserções idempotentes por `on conflict (id) do nothing`. | Navegador não fala com o banco; segurança continua no banco. |
| T12 | Cabeçalhos de segurança (CSP restrita, `frame-ancestors 'none'`, `noindex`) via `public/_headers`. | Hardening sem custo. |

## Premissas adotadas (revisáveis)

- P1. Limite mensal definido na categoria principal e consome também os gastos das subcategorias. Não acumula saldo entre meses.
- P2. Transferências próprias são registradas apenas como realizadas na V1 (sem transferência planejada/recorrente).
- P3. Forma de pagamento "crédito" no lançamento rápido cria uma compra no cartão (não uma despesa de conta).
- P4. (Revista) Previsões e recorrências são de conta (Pix, débito, outros e receitas). Gastos recorrentes no cartão são lançados como compra quando ocorrem; a projeção considera faturas não pagas. Evita dupla contagem entre previsão e fatura.
- P5. A projeção de saldo inclui as faturas em aberto pelo vencimento (debitadas da conta padrão de pagamento), além das receitas/despesas previstas.
- P6. Dia de fechamento/vencimento inexistente no mês (ex.: 31 em fevereiro) usa o último dia do mês.
- P7. Pagamento de fatura é integral e único por fatura, mas registra o valor efetivamente pago (pode diferir do total calculado); a tela mostra a diferença entre compras e valor pago. Pagamento pode ser editado ou desfeito (auditado).
- P8. Compras continuam editáveis/excluíveis mesmo com fatura paga; a fatura é recalculada e a diferença aparece para conciliação (estorno/crédito no cartão fora do escopo).
- P9. Faturas são materializadas (datas de fechamento/vencimento fixadas na criação). Alterar fechamento/vencimento do cartão vale para faturas ainda não criadas.
- P15. A fatura é paga por conta do mesmo ambiente do cartão; pagar fatura PJ com conta PF exige antes uma transferência.
- P16. Compra no cartão não pode ter data futura; parcelas de 1 a 48.
- P11. Saldo pode ficar negativo (ex.: cheque especial); o sistema não bloqueia, apenas mostra.
- P12. Movimento realizado não pode ter data futura nem anterior à data do saldo inicial da conta; futuro é planejamento (etapa 4).
- P13. Conta e categoria arquivadas continuam no histórico e nos saldos, mas não recebem novos lançamentos. O ambiente (PF/PJ) de conta e categoria não muda após criada.
- P14. Ajuste de saldo não é editável: exclui-se e registra-se outro (ambos auditados).
- P17. Recorrência mensal ou anual, calculada sempre a partir da data inicial (dia 31 vira o último dia em meses curtos, sem deriva). Ocorrências são geradas sob demanda até o mês consultado (máx. 5 anos à frente) e uma ocorrência excluída não volta.
- P18. "Esta e futuras" encerra a regra na véspera da ocorrência e cria uma nova regra; previstas futuras da regra antiga são removidas, realizadas/canceladas ficam. Regras não são editadas diretamente.
- P19. Confirmar grava valor/data reais e preserva a previsão; dá para desfazer a confirmação e cancelar/reativar uma ocorrência.
- P20. Projeção do mês = saldo atual + previstos pendentes até o fim do mês (inclusive atrasados) − faturas não pagas com vencimento até o fim do mês. Mês passado mostra o saldo realizado no fim do mês. Projeção é por ambiente (faturas não têm conta definida antes do pagamento).
- P21. Limite: consumo realizado (conta + cartão na data da compra) contra o limite vigente; previsões pendentes aparecem à parte. Arquivar a categoria mantém o histórico.
- P22. Indicador de limite: abaixo de 80% "dentro do limite", de 80% a 100% "atenção", acima de 100% "excedido". Novo limite vale por padrão "deste mês em diante"; "só neste mês" também disponível. Fatura sem compras não aparece como pendência.
- P23. Rendimento manual de reserva aumenta reservado e total da conta, aparece no extrato e na lista do mês ("Rendimentos de reserva"), mas não conta como receita do mês. Meta sem conta também aceita rendimento (só progresso).
- P24. Meta vinculada a uma conta: os aportes/retiradas são reservas reais daquela conta (o progresso é parte do reservado, nunca somado de novo). A conta da meta é definida na criação e não muda. Meta sem conta é virtual e não aceita conta no movimento.
- P25. Retirada direta da conta só usa a reserva livre (fora de metas); dinheiro de meta sai pela meta. Meta com valor guardado não pode ser excluída (retirar antes ou arquivar). Meta arquivada não recebe aportes.
- P26. Saldo do resumo e projeção do mês partem do disponível (total − reservado). Validação de "guardar ≤ disponível" usa o disponível atual; movimentos de reserva não podem ter data futura. Tipo, conta e meta de um movimento não mudam (exclua e registre outro); valor, data e motivo são editáveis.
- P27. "Ocultar valores" (botão de olho no topo) mascara todos os valores exibidos em todas as telas (R$ ••••) e é lembrado neste navegador. Campos de formulário que a usuária abre para digitar ou editar mostram o valor em edição.
- P28. Consolidado é somente leitura: saldos disponível/reservado/total, resumo do mês PF | PJ | soma e disponível por conta, sem botões de lançamento nem links para extrato. Soma direta de PF + PJ: transferências entre ambientes já não são receita nem despesa em nenhum lado.
- P29. No celular, a navegação principal fica numa barra inferior fixa; o botão "+" de lançamento rápido fica acima dela.
- P30. Projeção de caixa (definição aprovada): topo de PF, PJ e Consolidado com Caixa atual, Após contas previstas e Caixa projetado, para o mês selecionado e meses futuros (incluindo pendências dos meses intermediários e atrasadas). Em mês já encerrado não há o que simular: mostra só o disponível no fim do mês. O "Disponível hoje" do cabeçalho saiu por repetir o Caixa atual.
- P10. Valor movido para reserva não pode exceder o disponível; retirada não pode exceder o reservado da conta/meta.

## Decisões da usuária (21/12/2026)

- D1. Pode haver vários cartões, tanto PF quanto PJ (amplia o "um cartão" do PRD).
- D2. Categoria/limite: a compra no cartão conta integralmente no mês da compra, não por parcela. Caixa sai no pagamento da fatura.
- D3. Compra no dia do fechamento entra na fatura seguinte.
- D4. A fatura de uma compra é sempre definida pela data da compra, mesmo que a fatura já tenha sido paga; o pagamento pode ter valor ajustado e compras faltantes são lançadas depois na mesma fatura.
- D5. Backup diário (03:17 de Brasília), guardado por 90 dias como artefato privado do GitHub (confirmado em 21/12/2026). Publicação autorizada (inicialmente na conta Supabase pessoal da Marina; substituído por D6).
- D6. Trocar o Supabase pelo Neon e usar a mesma stack Cloudflare do gerenciador de projetos (Worker com API e login próprio), num projeto Neon e num Worker separados dos do gerenciador (confirmado em 21/12/2026).
- D7. Visual pastel aprovado (21/12/2026): fonte Plus Jakarta Sans auto-hospedada, cards com a cor do banco, projeção de caixa colorida e tags de status com indicador. Verde/amarelo/vermelho seguem só para estados.

## Pendências que afetam cálculos (aguardando a usuária)

- Nenhuma.
