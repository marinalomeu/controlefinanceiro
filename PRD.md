# Produto — Controle Financeiro
Aplicação web privada, individual, responsiva, em português brasileiro. Objetivo: controlar fluxo de caixa, gastos, planejamento e reservas, não gerir investimentos. Desktop para análise, celular para lançamento rápido. Login privado, sem cadastro público. Dados centralizados e sincronizados.
## Escopo
- Ambientes PF e PJ independentes; visão consolidada exclusivamente analítica. PJ inicialmente Nubank; PF múltiplas contas configuráveis. Transferências próprias inclusive PF/PJ não são receitas/despesas consolidadas.
- Contas: cadastrar, editar, arquivar, saldo inicial, correções auditáveis; cards com saldo disponível, detalhe com saldo reservado e total, extrato filtrável por dia/semana/mês. Saldos acumulam entre meses.
- Receitas manuais: valor, data, origem, conta. Despesas: valor, descrição, categoria/subcategoria, forma de pagamento, conta e data. Lançamento rápido com data atual editável. Editar/excluir com histórico e recálculo.
- Categorias/subcategorias configuráveis, arquivamento preserva histórico. Limites mensais opcionais exclusivamente em reais, não acumulativos, sem percentual da renda, repetidos até alteração; edição somente mês ou mês e futuros. Indicadores de consumo, sem bloqueio.
- Um cartão de crédito, fechamento e vencimento configuráveis, compras parceladas distribuídas em faturas, pagamento integral manual pela conta escolhida. Listas agrupadas por forma de pagamento, fatura expansível em compras. Compras classificadas por categoria pelo valor integral no mês da compra; compromissos por vencimento e caixa por pagamento efetivo.
- Planejamento de meses futuros, receitas/despesas únicas e recorrentes fixas ou estimadas, confirmação manual com valor/data reais, previsão preservada. Recorrência indefinida ou com fim, edição de ocorrência ou futuras, cancelamento sem apagar histórico. Checklist interno de pendências e atrasos.
- PJ: checklist de nota fiscal por receita (não se aplica, pendente, emitida); sem emissão ou armazenamento.
- Lista de desejos sem compromisso financeiro; converter em meta opcionalmente. Metas com valor-alvo, aportes, retiradas, progresso, histórico e vínculo opcional com reserva bancária; sem vínculo, aporte altera apenas progresso, sem alterar saldo bancário. Rendimento manual, sem cálculo de CDI.
- Ocultar valores; backups periódicos; sem notificações externas, exportação, integração bancária, importação, IA, documentos ou multiusuário.

## Projeção de caixa — definição aprovada
Dashboard PF, PJ e consolidado: três indicadores separados para o mês selecionado: caixa disponível atual, caixa após pagar compromissos previstos pendentes (sem receitas futuras), e caixa projetado incluindo recebimentos previstos pendentes. Simulação somente leitura, sem alterar saldos ou confirmar lançamentos.
