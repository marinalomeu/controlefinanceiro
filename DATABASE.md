# Modelagem proposta
Todas as entidades com UUID, owner_id, timestamps; RLS e FKs coerentes por proprietário. Valores bigint em centavos; datas date, timestamps timestamptz.
- accounts: environment PF/PJ, bank, name, color, opening_balance, opening_date, archived_at.
- categories: environment, parent_id opcional, name, color, archived_at; budgets: category, month, amount fixo em centavos, regras de vigência; sem percentual ou acúmulo.
- transactions: environment, account, kind, category, description/origin, payment_method, planned_amount/date, actual_amount/date, status, recurrence_id, deleted_at; receita PJ com invoice_tax_status.
- transfers: source/destination accounts, amount, date, status; operação atômica, contas distintas.
- cards: owner, closing_day, due_day; purchases: card, category, purchase_date, amount, installments; installments: purchase, invoice, number, amount; invoices: cycle, close/due date, status; invoice_payments: invoice unique, account, amount, date.
- recurrence_rules: template, frequency, start/end, estimate, active; unique occurrence key.
- goals: target, title, optional account; wishes: title, optional target, converted_goal_id; reserve_movements: account opcional, goal opcional, kind, amount, date, reason. Separar reserva real e progresso virtual.
- audit_events: actor, entity, action, before/after, timestamp; balance_adjustments com motivo.
Criar consultas distintas de gastos pela data original da compra e valor integral, compromissos por vencimento e caixa por pagamento efetivo. Definir ledger/view canônica para evitar dupla contabilização; saldo derivado de movimentos realizados, não de edição arbitrária. Constraints para valores positivos, parcelas, status e vínculos. Índices owner/environment/date/status, unicidade de fatura e ocorrência. Migrations versionadas, testes de isolamento e atomicidade.
