-- Projeção de caixa (definição aprovada): caixa atual, após contas previstas e projetado.
-- Exemplo aprovado: 5000 disponíveis, 2300 a pagar, 1000 a receber -> 5000 / 2700 / 3700.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000005a', 'marina@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000005a');

-- Conta com 6000; 1000 guardados em reserva: disponível 5000 (reserva fica fora do caixa).
insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a5000000-0000-0000-0000-0000000000a1', 'PF', 'Inter', 'Inter PF', 600000, '2026-01-01'),
  ('a5000000-0000-0000-0000-0000000000a2', 'PJ', 'Nubank', 'Nubank PJ', 0, '2026-01-01');
insert into public.reserve_movements (account_id, kind, amount, movement_date)
  values ('a5000000-0000-0000-0000-0000000000a1', 'guardar', 100000, '2026-01-02');
insert into public.categories (id, environment, name) values
  ('c5000000-0000-0000-0000-0000000000c1', 'PF', 'Casa'),
  ('c5000000-0000-0000-0000-0000000000c2', 'PJ', 'Ferramentas');
-- Fecha dia 1 e vence dia 10: a fatura de uma compra de hoje vence em até ~40 dias.
insert into public.cards (id, environment, name, bank, closing_day, due_day) values
  ('ca500000-0000-0000-0000-0000000000c1', 'PF', 'Cartão PF', 'Inter', 1, 10),
  ('ca500000-0000-0000-0000-0000000000c2', 'PJ', 'Cartão PJ', 'Nubank', 1, 10);

-- Horizonte: mês de hoje + 70 dias (inclui os fluxos pendentes dos meses intermediários).
create temp table h on commit drop as
  select date_trunc('month', public.today_sp() + 70)::date as m;
grant select on h to authenticated;

-- Saídas pendentes: 300 atrasada + 1500 prevista + fatura de 500 = 2300.
insert into public.transactions (id, account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date) values
  ('75000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-0000000000a1', 'despesa',
   'c5000000-0000-0000-0000-0000000000c1', 'Atrasada', 'pix', 'previsto', 30000, public.today_sp() - 1),
  ('75000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-0000000000a1', 'despesa',
   'c5000000-0000-0000-0000-0000000000c1', 'Aluguel', 'pix', 'previsto', 150000, public.today_sp() + 20),
  -- Além do horizonte: não entra.
  ('75000000-0000-0000-0000-000000000003', 'a5000000-0000-0000-0000-0000000000a1', 'despesa',
   'c5000000-0000-0000-0000-0000000000c1', 'Longe', 'pix', 'previsto', 99900, public.today_sp() + 200);
insert into public.card_purchases (id, card_id, category_id, description, purchase_date, amount)
  values ('b5000000-0000-0000-0000-000000000001', 'ca500000-0000-0000-0000-0000000000c1',
          'c5000000-0000-0000-0000-0000000000c1', 'Mercado', public.today_sp(), 50000);
-- Recebimento pendente: 1000.
insert into public.transactions (id, account_id, kind, description, status, planned_amount, planned_date)
  values ('75000000-0000-0000-0000-000000000004', 'a5000000-0000-0000-0000-0000000000a1', 'receita',
          'Cliente', 'previsto', 100000, public.today_sp() + 30);

select tests.assert(
  (select row(current_balance, after_bills_balance, projected_balance, pending_outflows, pending_inflows)
     from public.month_overview('PF', (select m from h)))
    = row(500000::bigint, 270000::bigint, 370000::bigint, 230000::bigint, 100000::bigint),
  'exemplo aprovado: 5000 / 2700 / 3700');

-- Consultar a projeção não altera saldo nem status.
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a5000000-0000-0000-0000-0000000000a1') = 500000
  and (select count(*) from public.transactions where status = 'previsto') = 4,
  'projeção é somente leitura');

-- Confirmar o aluguel e pagar a fatura: caixa cai, compromisso sai, sem dupla contagem.
update public.transactions set status = 'realizado', actual_amount = 150000, actual_date = public.today_sp()
  where id = '75000000-0000-0000-0000-000000000002';
insert into public.invoice_payments (account_id, invoice_id, amount, payment_date)
  select 'a5000000-0000-0000-0000-0000000000a1', invoice_id, 50000, public.today_sp()
  from public.invoice_summaries
  where card_id = 'ca500000-0000-0000-0000-0000000000c1' and total_amount > 0;
select tests.assert(
  (select row(current_balance, after_bills_balance, projected_balance)
     from public.month_overview('PF', (select m from h)))
    = row(300000::bigint, 270000::bigint, 370000::bigint),
  'pagar atualiza caixa e retira o compromisso, sem dupla contagem');

-- Parcelada: 300 em 3x de 100; compromisso de cada parcela no mês do vencimento.
insert into public.card_purchases (id, card_id, category_id, description, purchase_date, amount, installments)
  values ('b5000000-0000-0000-0000-000000000002', 'ca500000-0000-0000-0000-0000000000c2',
          'c5000000-0000-0000-0000-0000000000c2', 'Notebook', public.today_sp(), 30000, 3);
select tests.assert(
  (select pending_outflows from public.month_overview('PJ',
     (select min(due_date) from public.invoice_summaries
      where card_id = 'ca500000-0000-0000-0000-0000000000c2' and total_amount > 0))) = 10000,
  'mês do 1º vencimento: compromisso de 100');
select tests.assert(
  (select pending_outflows from public.month_overview('PJ',
     (select max(due_date) from public.invoice_summaries
      where card_id = 'ca500000-0000-0000-0000-0000000000c2' and total_amount > 0))) = 30000,
  'até o último vencimento: 300 em compromissos');
-- Gasto por categoria: valor integral na data da compra.
select tests.assert(
  (select sum(amount) from public.expense_entries
    where card_id = 'ca500000-0000-0000-0000-0000000000c2' and entry_date = public.today_sp()) = 30000,
  'gasto de 300 no mês da compra');

-- Limite fixo em reais e não acumulativo: 500 com gasto de 300 continua 500 no mês seguinte.
select public.set_category_budget('c5000000-0000-0000-0000-0000000000c2',
  date_trunc('month', public.today_sp())::date, 50000, 'futuros');
select tests.assert(
  (select row(budget, spent) from public.category_month_status('PJ', public.today_sp())
    where category_id = 'c5000000-0000-0000-0000-0000000000c2') = row(50000::bigint, 30000::bigint),
  'limite 500 com gasto de 300 no mês da compra');
select tests.assert(
  (select budget from public.category_month_status('PJ', (date_trunc('month', public.today_sp()) + interval '1 month')::date)
    where category_id = 'c5000000-0000-0000-0000-0000000000c2') = 50000,
  'limite não acumula: segue 500 no mês seguinte');

-- Outra usuária não vê a projeção.
reset role;
select tests.create_user('00000000-0000-0000-0000-00000000005b', 'intrusa@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000005b');
select tests.assert(
  (select row(current_balance, after_bills_balance) from public.month_overview('PF', (select m from h)))
    = row(0::bigint, 0::bigint),
  'isolamento da projeção');

rollback;
