-- Cartões: ciclos de fatura, parcelas, pagamento integral único, caixa e competência.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'marina@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000a');

insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PF', 'Inter', 'Inter PF', 100000, '2026-01-01'),
  ('a0000000-0000-0000-0000-0000000000a2', 'PJ', 'Nubank', 'Nubank PJ', 100000, '2026-01-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'PF', 'Mercado'),
  ('c0000000-0000-0000-0000-0000000000c2', 'PJ', 'Software');
insert into public.cards (id, environment, name, bank, closing_day, due_day) values
  ('ca000000-0000-0000-0000-0000000000c1', 'PF', 'Inter Black', 'Inter', 10, 17),
  ('ca000000-0000-0000-0000-0000000000c2', 'PF', 'Nubank PF', 'Nubank', 31, 7),
  ('ca000000-0000-0000-0000-0000000000c3', 'PJ', 'Nubank PJ', 'Nubank', 25, 5);

-- Datas de fatura: meses curtos e vencimento no mês seguinte.
select tests.assert(
  (select row(closing_date, due_date) from public.invoice_dates('2026-02-01', 31, 7))
    = row('2026-02-28'::date, '2026-03-07'::date), 'fechamento 31 em fevereiro vira 28');
select tests.assert(
  (select row(closing_date, due_date) from public.invoice_dates('2028-02-01', 30, 7))
    = row('2028-02-29'::date, '2028-03-07'::date), 'ano bissexto');
select tests.assert(
  (select row(closing_date, due_date) from public.invoice_dates('2026-11-01', 10, 17))
    = row('2026-11-10'::date, '2026-11-17'::date), 'vencimento no mesmo mês');
select tests.assert(
  (select row(closing_date, due_date) from public.invoice_dates('2026-11-01', 5, 5))
    = row('2026-11-05'::date, '2026-12-05'::date), 'vencimento igual ao fechamento vai ao mês seguinte');

-- Compras de 50 e 100 na mesma fatura; compra no dia do fechamento vai para a seguinte.
insert into public.card_purchases (id, card_id, category_id, description, purchase_date, amount) values
  ('b0000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'Feira', '2026-11-03', 5000),
  ('b0000000-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'Padaria', '2026-11-09', 10000),
  ('b0000000-0000-0000-0000-000000000003', 'ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'No fechamento', '2026-11-10', 700);

select tests.assert(
  (select row(total_amount, items) from public.invoice_summaries
   where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01')
    = row(15000::bigint, 2), 'fatura de novembro soma 150 com 2 compras');
select tests.assert(
  (select reference_month from public.card_installments where purchase_id = 'b0000000-0000-0000-0000-000000000003')
    = '2026-12-01', 'compra no dia do fechamento entra na fatura seguinte');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 100000,
  'compra no cartão não altera caixa');
select tests.assert(
  (select environment from public.card_purchases where id = 'b0000000-0000-0000-0000-000000000001') = 'PF',
  'ambiente derivado do cartão');

-- Parcelamento: 100,00 em 3 → 33,34 + 33,33 + 33,33 em faturas consecutivas.
insert into public.card_purchases (id, card_id, category_id, description, purchase_date, amount, installments) values
  ('b0000000-0000-0000-0000-000000000004', 'ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'Parcelado', '2026-11-20', 10000, 3);
select tests.assert(
  (select array_agg(amount order by number) from public.card_installments where purchase_id = 'b0000000-0000-0000-0000-000000000004')
    = array[3334, 3333, 3333]::bigint[], 'parcelas somam o valor exato');
select tests.assert(
  (select array_agg(reference_month order by number) from public.card_installments where purchase_id = 'b0000000-0000-0000-0000-000000000004')
    = array['2026-12-01', '2027-01-01', '2027-02-01']::date[], 'parcelas em faturas consecutivas');

-- Fevereiro com fechamento 31: compra em 28/02 entra na fatura de março.
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount, id) values
  ('ca000000-0000-0000-0000-0000000000c2', 'c0000000-0000-0000-0000-0000000000c1', 'Fim de fevereiro', '2026-02-28', 1000, 'b0000000-0000-0000-0000-000000000005'),
  ('ca000000-0000-0000-0000-0000000000c2', 'c0000000-0000-0000-0000-0000000000c1', 'Antes', '2026-02-27', 1000, 'b0000000-0000-0000-0000-000000000006');
select tests.assert(
  (select array_agg(reference_month order by purchase_id) from public.card_installments
   where purchase_id in ('b0000000-0000-0000-0000-000000000005', 'b0000000-0000-0000-0000-000000000006'))
    = array['2026-03-01', '2026-02-01']::date[], 'fechamento em mês curto');

-- Competência de categoria: compra inteira no mês da compra.
select tests.assert(
  (select sum(amount) from public.expense_entries
   where category_id = 'c0000000-0000-0000-0000-0000000000c1' and entry_date between '2026-11-01' and '2026-11-30')
    = 25700, 'categoria conta compras de novembro pelo valor integral (50+100+7+100)');

-- Pagamento integral: debita a conta uma vez; repetido não duplica.
insert into public.invoice_payments (id, invoice_id, account_id, amount, payment_date)
  select 'd0000000-0000-0000-0000-000000000001', invoice_id, 'a0000000-0000-0000-0000-0000000000a1', 15000, '2026-11-17'
  from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 85000,
  'pagamento reduz a conta');
select tests.assert_fails(
  $$insert into public.invoice_payments (invoice_id, account_id, amount, payment_date)
    select invoice_id, 'a0000000-0000-0000-0000-0000000000a1', 15000, '2026-11-17'
    from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01'$$,
  'pagamento repetido recusado', '23505');
select tests.assert(
  (select status from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01') = 'paga',
  'fatura paga');
select tests.assert(
  not exists (select 1 from public.expense_entries where source_id = 'd0000000-0000-0000-0000-000000000001'),
  'pagamento não é despesa categorizada');
select tests.assert(
  (select source from public.ledger_entries where source_id = 'd0000000-0000-0000-0000-000000000001') = 'pagamento_fatura',
  'pagamento no livro-razão');

-- Compra esquecida com data dentro do ciclo pago vai para a fatura paga (pela data).
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount) values
  ('ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'Esquecida', '2026-11-08', 2000);
select tests.assert(
  (select row(total_amount, paid_amount) from public.invoice_summaries
   where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01')
    = row(17000::bigint, 15000::bigint), 'fatura paga recalculada, diferença visível');

-- Ajuste do valor pago recalcula o caixa; desfazer pagamento devolve o saldo.
update public.invoice_payments set amount = 17000 where id = 'd0000000-0000-0000-0000-000000000001';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 83000,
  'ajuste do valor pago');
update public.invoice_payments set deleted_at = now() where id = 'd0000000-0000-0000-0000-000000000001';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 100000,
  'pagamento desfeito devolve saldo');
select tests.assert(
  (select status from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01') <> 'paga',
  'fatura volta a não paga');

-- Conta de outro ambiente não paga a fatura; data futura recusada.
select tests.assert_fails(
  $$insert into public.invoice_payments (invoice_id, account_id, amount, payment_date)
    select invoice_id, 'a0000000-0000-0000-0000-0000000000a2', 100, '2026-11-17'
    from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01'$$,
  'conta PJ não paga cartão PF', '23503');
select tests.assert_fails(
  format($$insert into public.invoice_payments (invoice_id, account_id, amount, payment_date)
    select invoice_id, 'a0000000-0000-0000-0000-0000000000a1', 100, %L
    from public.invoice_summaries where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01'$$,
    public.today_sp() + 1),
  'pagamento no futuro', 'P0001');

-- Compra: categoria do mesmo ambiente, data não futura, parcelas válidas.
select tests.assert_fails(
  $$insert into public.card_purchases (card_id, category_id, description, purchase_date, amount)
    values ('ca000000-0000-0000-0000-0000000000c3', 'c0000000-0000-0000-0000-0000000000c1', 'x', '2026-11-01', 100)$$,
  'categoria PF em cartão PJ', '23503');
select tests.assert_fails(
  format($$insert into public.card_purchases (card_id, category_id, description, purchase_date, amount)
    values ('ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'x', %L, 100)$$, public.today_sp() + 1),
  'compra no futuro', 'P0001');
select tests.assert_fails(
  $$insert into public.card_purchases (card_id, category_id, description, purchase_date, amount, installments)
    values ('ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c1', 'x', '2026-11-01', 2, 3)$$,
  'parcela menor que 1 centavo', '23514');

-- Editar a data move a compra de fatura; excluir remove da fatura.
update public.card_purchases set purchase_date = '2026-11-15' where id = 'b0000000-0000-0000-0000-000000000001';
select tests.assert(
  (select reference_month from public.card_installments where purchase_id = 'b0000000-0000-0000-0000-000000000001') = '2026-12-01',
  'edição de data recalcula a fatura');
update public.card_purchases set deleted_at = now() where id = 'b0000000-0000-0000-0000-000000000002';
select tests.assert(
  not exists (select 1 from public.card_installments where purchase_id = 'b0000000-0000-0000-0000-000000000002'),
  'compra excluída sai da fatura');

-- Mudar o fechamento não altera faturas já criadas.
update public.cards set closing_day = 20 where id = 'ca000000-0000-0000-0000-0000000000c1';
select tests.assert(
  (select closing_date from public.card_invoices where card_id = 'ca000000-0000-0000-0000-0000000000c1' and reference_month = '2026-11-01')
    = '2026-11-10', 'fatura existente mantém datas');

-- Cliente não cria faturas diretamente.
select tests.assert_fails(
  $$insert into public.card_invoices (owner_id, card_id, environment, reference_month, closing_date, due_date)
    values ('00000000-0000-0000-0000-00000000000a', 'ca000000-0000-0000-0000-0000000000c1', 'PF', '2030-01-01', '2030-01-10', '2030-01-17')$$,
  'fatura não é gravável pelo cliente', '42501');

-- Outra usuária não vê nem usa cartões alheios.
reset role;
select tests.create_user('00000000-0000-0000-0000-00000000000b', 'b@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000b');
select tests.assert((select count(*) from public.cards) = 0, 'B não vê cartões');
select tests.assert((select count(*) from public.card_invoices) = 0, 'B não vê faturas');
select tests.assert((select count(*) from public.card_installments) = 0, 'B não vê parcelas');
select tests.assert((select count(*) from public.invoice_summaries) = 0, 'B não vê resumos');
select tests.assert((select count(*) from public.expense_entries) = 0, 'B não vê despesas');
select tests.assert_fails(
  $$select public.ensure_invoice('ca000000-0000-0000-0000-0000000000c1', '2031-01-01')$$,
  'B não cria fatura em cartão de A', 'P0002');

reset role;
select tests.login_anon();
select tests.assert_fails($$select 1 from public.invoice_summaries$$, 'anon não lê faturas', '42501');

rollback;
