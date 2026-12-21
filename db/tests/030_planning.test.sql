-- Planejamento: previsões, confirmação, recorrências, projeção, pendências e limites.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'marina@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000a');

insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PF', 'Inter', 'Inter PF', 100000, '2026-01-01'),
  ('a0000000-0000-0000-0000-0000000000a2', 'PJ', 'Nubank', 'Nubank PJ', 0, '2026-01-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'PF', 'Casa'),
  ('c0000000-0000-0000-0000-0000000000c2', 'PF', 'Lazer');
insert into public.categories (id, environment, parent_id, name) values
  ('c0000000-0000-0000-0000-0000000000c3', 'PF', 'c0000000-0000-0000-0000-0000000000c1', 'Luz');

-- Previsão de fevereiro feita agora não afeta saldo.
insert into public.transactions (id, account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date)
  values ('70000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1', 'despesa',
          'c0000000-0000-0000-0000-0000000000c3', 'IPTU', 'pix', 'previsto', 30000, public.today_sp() + 60);
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 100000,
  'previsão não afeta saldo');
-- Previsão é editável enquanto prevista.
update public.transactions set planned_amount = 32000 where id = '70000000-0000-0000-0000-000000000001';

-- Confirmação com valor diferente preserva a previsão.
update public.transactions
  set status = 'realizado', actual_amount = 31500, actual_date = public.today_sp()
  where id = '70000000-0000-0000-0000-000000000001';
select tests.assert(
  (select row(planned_amount, actual_amount, status::text) from public.transactions where id = '70000000-0000-0000-0000-000000000001')
    = row(32000::bigint, 31500::bigint, 'realizado'::text), 'confirmação preserva previsão');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 68500,
  'confirmação afeta saldo pelo valor real');
select tests.assert_fails(
  $$update public.transactions set planned_amount = 1 where id = '70000000-0000-0000-0000-000000000001'$$,
  'previsão imutável após confirmação', 'P0001');
-- Desfazer confirmação exige limpar o realizado.
select tests.assert_fails(
  $$update public.transactions set status = 'previsto' where id = '70000000-0000-0000-0000-000000000001'$$,
  'voltar a previsto exige limpar realizado', '23514');
update public.transactions set status = 'previsto', actual_amount = null, actual_date = null
  where id = '70000000-0000-0000-0000-000000000001';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 100000,
  'desfazer confirmação devolve saldo');

-- Lançamento realizado sem previsão não muda de status; não nasce cancelado.
insert into public.transactions (id, account_id, kind, description, actual_amount, actual_date)
  values ('70000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-0000000000a1', 'receita', 'Reembolso', 1000, '2026-12-01');
select tests.assert_fails(
  $$update public.transactions set status = 'cancelado' where id = '70000000-0000-0000-0000-000000000002'$$,
  'realizado sem previsão não muda de status', 'P0001');

-- Recorrência mensal no dia 31: sem deriva, último dia nos meses curtos; geração idempotente.
insert into public.recurrence_rules (id, account_id, kind, category_id, description, payment_method, amount, is_estimate, start_date)
  values ('e0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1', 'despesa',
          'c0000000-0000-0000-0000-0000000000c3', 'Conta de luz', 'debito', 15000, true, '2027-01-31');
select public.generate_occurrences('2027-04-30');
select public.generate_occurrences('2027-04-30');
select tests.assert(
  (select array_agg(planned_date order by planned_date) from public.transactions
   where recurrence_id = 'e0000000-0000-0000-0000-000000000001')
    = array['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']::date[],
  'ocorrências mensais sem duplicar nem derivar');
select tests.assert(
  (select bool_and(is_estimate and status = 'previsto') from public.transactions
   where recurrence_id = 'e0000000-0000-0000-0000-000000000001'), 'ocorrências estimadas e previstas');

-- Ocorrência excluída não volta.
update public.transactions set deleted_at = now()
  where recurrence_id = 'e0000000-0000-0000-0000-000000000001' and planned_date = '2027-02-28';
select public.generate_occurrences('2027-04-30');
select tests.assert(
  (select count(*) from public.transactions where recurrence_id = 'e0000000-0000-0000-0000-000000000001' and deleted_at is null) = 3,
  'ocorrência excluída não é recriada');

-- Confirmar janeiro (passado preservado), depois alterar março em diante.
update public.transactions set status = 'previsto' where false;
update public.transactions
  set status = 'cancelado'
  where recurrence_id = 'e0000000-0000-0000-0000-000000000001' and planned_date = '2027-01-31';
select public.update_recurrence_from(
  (select id from public.transactions where recurrence_id = 'e0000000-0000-0000-0000-000000000001' and planned_date = '2027-03-31'),
  'a0000000-0000-0000-0000-0000000000a1', 'c0000000-0000-0000-0000-0000000000c3', 'Conta de luz (nova tarifa)',
  'debito', 18000, false, '2027-03-31');
select tests.assert(
  (select array_agg(row(planned_date, planned_amount, status::text)::text order by planned_date) from public.transactions
   where description like 'Conta de luz%' and deleted_at is null)
    = array[
      row('2027-01-31'::date, 15000::bigint, 'cancelado')::text,
      row('2027-03-31'::date, 18000::bigint, 'previsto')::text,
      row('2027-04-30'::date, 18000::bigint, 'previsto')::text
    ],
  'edição futura preserva passado e substitui futuras');
select tests.assert(
  (select end_date from public.recurrence_rules where id = 'e0000000-0000-0000-0000-000000000001') = '2027-03-30',
  'regra antiga encerrada');

-- Encerrar recorrência remove só as pendentes a partir da data.
select public.end_recurrence(
  (select recurrence_id from public.transactions where description = 'Conta de luz (nova tarifa)' limit 1), '2027-04-01');
select tests.assert(
  (select count(*) from public.transactions where description = 'Conta de luz (nova tarifa)' and deleted_at is null) = 1,
  'encerramento mantém anteriores');
select public.generate_occurrences('2027-06-30');
select tests.assert(
  (select count(*) from public.transactions where description like 'Conta de luz%' and deleted_at is null) = 2,
  'regra encerrada não gera mais');

-- Regra não é editável diretamente.
select tests.assert_fails(
  $$update public.recurrence_rules set amount = 1$$, 'regra imutável', '42501');

-- Receita PJ recorrente nasce com NF pendente.
insert into public.recurrence_rules (account_id, kind, description, amount, start_date)
  values ('a0000000-0000-0000-0000-0000000000a2', 'receita', 'Cliente fixo', 500000, '2027-01-05');
select public.generate_occurrences('2027-01-31');
select tests.assert(
  (select invoice_tax_status from public.transactions where description = 'Cliente fixo') = 'pendente',
  'receita PJ prevista com NF pendente');

-- Projeção: saldo atual + previstos pendentes até o fim do mês − faturas não pagas.
reset role;
select tests.login_as('00000000-0000-0000-0000-00000000000a');
insert into public.cards (id, environment, name, bank, closing_day, due_day) values
  ('ca000000-0000-0000-0000-0000000000c1', 'PF', 'Cartão', 'Inter', 1, 10);
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount)
  values ('ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c2', 'Cinema', public.today_sp(), 4000);
select tests.assert(
  (select row(income_pending, expenses_pending) from public.month_overview('PJ', '2027-01-01'))
    = row(500000::bigint, 0::bigint), 'previstos do mês PJ');
select tests.assert(
  (select projected_balance from public.month_overview('PF', '2026-06-01')) = 100000,
  'mês passado usa saldo realizado no fim do mês');

-- Projeção com datas relativas a hoje (cenário isolado em outra usuária).
reset role;
select tests.create_user('00000000-0000-0000-0000-00000000000c', 'c@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000c');
insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000c1', 'PF', 'Itaú', 'Itaú', 100000, '2026-01-01');
insert into public.categories (id, environment, name) values ('c0000000-0000-0000-0000-0000000000cc', 'PF', 'Geral');
insert into public.cards (id, environment, name, bank, closing_day, due_day) values
  ('ca000000-0000-0000-0000-0000000000cc', 'PF', 'Cartão C', 'Itaú', 1, 10);
insert into public.transactions (account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date) values
  ('a0000000-0000-0000-0000-0000000000c1', 'despesa', 'c0000000-0000-0000-0000-0000000000cc', 'Atrasada', 'pix', 'previsto', 30000, public.today_sp() - 5),
  ('a0000000-0000-0000-0000-0000000000c1', 'despesa', 'c0000000-0000-0000-0000-0000000000cc', 'Longe', 'pix', 'previsto', 99900, public.today_sp() + 400);
insert into public.transactions (account_id, kind, description, status, planned_amount, planned_date) values
  ('a0000000-0000-0000-0000-0000000000c1', 'receita', 'Salário', 'previsto', 50000, public.today_sp() + 40);
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount)
  values ('ca000000-0000-0000-0000-0000000000cc', 'c0000000-0000-0000-0000-0000000000cc', 'Compra', public.today_sp(), 10000);
select tests.assert(
  (select row(current_balance, projected_balance, overdue_count)
   from public.month_overview('PF', (public.today_sp() + 45)::date))
    = row(100000::bigint, (100000 - 30000 + 50000 - 10000)::bigint, 1),
  'projeção: saldo + previstos pendentes (inclusive atrasados) − fatura, sem itens além do mês');
select tests.assert(
  (select projected_balance from public.month_overview('PF', '2026-06-01')) = 100000,
  'mês passado usa saldo realizado no fim do mês');
reset role;
select tests.login_as('00000000-0000-0000-0000-00000000000a');

-- Limites: vigência repetida, "só este mês" e "este e futuros"; subcategoria soma na principal.
select public.set_category_budget('c0000000-0000-0000-0000-0000000000c1', '2027-01-01', 50000, 'futuros');
select public.set_category_budget('c0000000-0000-0000-0000-0000000000c1', '2027-03-01', 20000, 'mes');
select tests.assert(
  (select array_agg(public.budget_for('c0000000-0000-0000-0000-0000000000c1', m::date) order by m)
   from generate_series('2026-12-01'::date, '2027-05-01', interval '1 month') m)
    = array[null, 50000, 50000, 20000, 50000, 50000]::bigint[],
  'limite repete até alteração; alteração só do mês');
select public.set_category_budget('c0000000-0000-0000-0000-0000000000c1', '2027-02-01', 40000, 'futuros');
select tests.assert(
  (select array_agg(public.budget_for('c0000000-0000-0000-0000-0000000000c1', m::date) order by m)
   from generate_series('2027-01-01'::date, '2027-04-01', interval '1 month') m)
    = array[50000, 40000, 40000, 40000]::bigint[],
  'alteração do mês e futuros substitui posteriores');
select tests.assert_fails(
  $$select public.set_category_budget('c0000000-0000-0000-0000-0000000000c3', '2027-01-01', 100, 'futuros')$$,
  'limite só em categoria principal', 'P0001');

-- Indicadores: 80% atenção, acima de 100% excedido.
select public.set_category_budget('c0000000-0000-0000-0000-0000000000c2', date_trunc('month', public.today_sp())::date, 5000, 'futuros');
select tests.assert(
  (select row(spent, level) from public.category_month_status('PF', public.today_sp()) where name = 'Lazer')
    = row(4000::bigint, 'atencao'::text), 'consumo 80% = atenção (compra no cartão conta no mês da compra)');
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount)
  values ('ca000000-0000-0000-0000-0000000000c1', 'c0000000-0000-0000-0000-0000000000c2', 'Show', public.today_sp(), 1001);
select tests.assert(
  (select level from public.category_month_status('PF', public.today_sp()) where name = 'Lazer') = 'excedido',
  'acima de 100% = excedido');
select tests.assert(
  (select row(planned, level) from public.category_month_status('PF', '2027-01-01') where name = 'Casa')
    = row(0::bigint, 'ok'::text), 'previsão cancelada não conta');

-- Isolamento.
reset role;
select tests.create_user('00000000-0000-0000-0000-00000000000b', 'b@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000b');
select tests.assert((select count(*) from public.recurrence_rules) = 0, 'B não vê recorrências');
select tests.assert((select count(*) from public.category_budgets) = 0, 'B não vê limites');
select tests.assert((select public.generate_occurrences('2027-12-31')) = 0, 'B não gera ocorrências de A');
select tests.assert((select current_balance from public.month_overview('PF', '2027-01-01')) = 0, 'B não vê projeção de A');
select tests.assert((select count(*) from public.category_month_status('PF', '2027-01-01')) = 0, 'B não vê categorias de A');
select tests.assert_fails(
  $$select public.set_category_budget('c0000000-0000-0000-0000-0000000000c1', '2027-01-01', 1, 'futuros')$$,
  'B não define limite de A');
select tests.assert_fails(
  $$select public.end_recurrence('e0000000-0000-0000-0000-000000000001', '2027-01-01')$$,
  'B não encerra recorrência de A', 'P0002');

rollback;
