-- Critérios de aceite do núcleo: saldos, transferências PJ→PF, virada de mês, correções.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'marina@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000a');

insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PJ', 'Nubank', 'Nubank PJ', 250000, '2026-10-01'),
  ('a0000000-0000-0000-0000-0000000000a2', 'PF', 'Inter', 'Inter PF', 0, '2026-10-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'PF', 'Mercado');

-- Saldo inicial não é receita.
select tests.assert(
  (select count(*) from public.transactions) = 0, 'saldo inicial não cria receita');
select tests.assert(
  (select total_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 250000,
  'saldo inicial PJ = 2500');

-- Transferências PJ → PF de 200 e 300.
insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000000a2', 20000, '2026-10-10'),
  ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000000a2', 30000, '2026-10-11');

select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 200000,
  'PJ fica com 2000');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 50000,
  'PF recebe 500');
select tests.assert(
  (select sum(total_balance) from public.account_balances) = 250000, 'consolidado inalterado');
select tests.assert(
  not exists (select 1 from public.ledger_entries where source in ('receita', 'despesa')),
  'transferência não gera receita nem despesa');

-- Receita e despesa realizadas afetam caixa; saldo acumula entre meses.
insert into public.transactions (account_id, kind, description, status, actual_amount, actual_date)
  values ('a0000000-0000-0000-0000-0000000000a2', 'receita', 'Reembolso', 'realizado', 10000, '2026-10-20');
insert into public.transactions (id, account_id, kind, category_id, description, payment_method, status, actual_amount, actual_date)
  values ('70000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a2', 'despesa',
          'c0000000-0000-0000-0000-0000000000c1', 'Feira', 'pix', 'realizado', 4550, '2026-11-02');

select tests.assert(
  public.account_balance_before('a0000000-0000-0000-0000-0000000000a2', '2026-11-01') = 60000,
  'saldo de outubro (500 + 100) passa para novembro');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 55450,
  'saldo PF após despesa de 45,50');

-- Previsto não afeta caixa.
insert into public.transactions (account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date)
  values ('a0000000-0000-0000-0000-0000000000a2', 'despesa', 'c0000000-0000-0000-0000-0000000000c1',
          'Previsto', 'pix', 'previsto', 99999, '2027-02-10');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 55450,
  'previsto não altera saldo');

-- Extrato com saldo acumulado.
select tests.assert(
  (select array_agg(running_balance) from public.account_statement(
     'a0000000-0000-0000-0000-0000000000a2', '2026-10-01', '2026-11-30'))
  = array[0, 20000, 50000, 60000, 55450]::bigint[],
  'extrato com saldo acumulado');
select tests.assert(
  (select array_agg(amount) from public.account_statement(
     'a0000000-0000-0000-0000-0000000000a2', '2026-11-01', '2026-11-30'))
  = array[-4550]::bigint[],
  'extrato filtrado por período');

-- Correção recalcula saldo e preserva auditoria.
update public.transactions set actual_amount = 5000 where id = '70000000-0000-0000-0000-000000000001';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 55000,
  'correção recalcula saldo');

-- Exclusão lógica recalcula e mantém histórico.
update public.transactions set deleted_at = now(), actual_amount = 1 where id = '70000000-0000-0000-0000-000000000001';
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 60000,
  'exclusão recalcula saldo');
select tests.assert(
  (select actual_amount from public.transactions where id = '70000000-0000-0000-0000-000000000001') = 5000,
  'exclusão não altera outros campos');
select tests.assert(
  (select array_agg(action order by created_at) from public.audit_events
   where entity_id = '70000000-0000-0000-0000-000000000001') = array['insert', 'update', 'update'],
  'auditoria registra criação, correção e exclusão');
select tests.assert_fails(
  $$update public.transactions set description = 'x' where id = '70000000-0000-0000-0000-000000000001'$$,
  'excluído é imutável', 'P0001');

-- Ajuste de saldo com motivo.
insert into public.balance_adjustments (account_id, amount, adjustment_date, reason)
  values ('a0000000-0000-0000-0000-0000000000a2', -1000, '2026-11-05', 'Tarifa não registrada');
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a2') = 59000,
  'ajuste altera saldo');
select tests.assert_fails(
  $$update public.balance_adjustments set amount = 5$$, 'ajuste não é editável', '42501');

-- Excluir transferência devolve saldos.
update public.transfers set deleted_at = now() where amount = 30000;
select tests.assert(
  (select available_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 230000,
  'exclusão de transferência recompõe origem');

rollback;
