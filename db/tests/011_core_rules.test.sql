-- Regras de integridade do núcleo.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'marina@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000a');

insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PJ', 'Nubank', 'Nubank PJ', 0, '2026-10-01'),
  ('a0000000-0000-0000-0000-0000000000a2', 'PF', 'Inter', 'Inter PF', 0, '2026-10-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'PF', 'Casa'),
  ('c0000000-0000-0000-0000-0000000000c2', 'PJ', 'Software');
insert into public.categories (id, environment, parent_id, name) values
  ('c0000000-0000-0000-0000-0000000000c3', 'PF', 'c0000000-0000-0000-0000-0000000000c1', 'Luz');

-- Ambiente é derivado da conta e categoria precisa ser do mesmo ambiente.
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'despesa', 'c0000000-0000-0000-0000-0000000000c2', 'x', 'pix', 100, '2026-11-01')$$,
  'categoria PJ em conta PF', '23503');

-- Despesa exige categoria e forma de pagamento; crédito não é despesa de conta.
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, description, payment_method, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'despesa', 'x', 'pix', 100, '2026-11-01')$$,
  'despesa sem categoria', '23514');
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'despesa', 'c0000000-0000-0000-0000-0000000000c3', 'x', 'credito', 100, '2026-11-01')$$,
  'crédito não é despesa de conta', '23514');

-- Valores positivos.
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, description, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'receita', 'x', -100, '2026-11-01')$$,
  'valor negativo', '23514');
select tests.assert_fails(
  $$insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000000a2', 0, '2026-11-01')$$,
  'transferência zero', '23514');

-- Transferência entre contas distintas.
select tests.assert_fails(
  $$insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000000a1', 10, '2026-11-01')$$,
  'transferência para a mesma conta', '23514');

-- Datas: realizado não pode ser futuro nem anterior à abertura.
select tests.assert_fails(
  format($$insert into public.transactions (account_id, kind, description, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'receita', 'x', 100, %L)$$, public.today_sp() + 1),
  'realizado no futuro', 'P0001');
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, description, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'receita', 'x', 100, '2026-09-30')$$,
  'antes da abertura', 'P0001');
select tests.assert_fails(
  format($$insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-0000000000a2', 10, %L)$$, public.today_sp() + 1),
  'transferência no futuro', 'P0001');

-- Receita PJ recebe checklist fiscal pendente; PF não tem.
insert into public.transactions (id, account_id, kind, description, actual_amount, actual_date) values
  ('70000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1', 'receita', 'Cliente X', 500000, '2026-11-01'),
  ('70000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-0000000000a2', 'receita', 'Reembolso', 100, '2026-11-01');
select tests.assert(
  (select invoice_tax_status from public.transactions where id = '70000000-0000-0000-0000-000000000001') = 'pendente',
  'receita PJ começa com NF pendente');
select tests.assert(
  (select invoice_tax_status from public.transactions where id = '70000000-0000-0000-0000-000000000002') is null,
  'receita PF sem NF');
update public.transactions set invoice_tax_status = 'emitida' where id = '70000000-0000-0000-0000-000000000001';
select tests.assert_fails(
  $$update public.transactions set invoice_tax_status = 'emitida' where id = '70000000-0000-0000-0000-000000000002'$$,
  'PF não aceita NF', '23514');

-- O tipo não muda; o ambiente não pode ser forjado.
select tests.assert_fails(
  $$update public.transactions set kind = 'despesa' where id = '70000000-0000-0000-0000-000000000002'$$,
  'tipo imutável', '42501');
select tests.assert_fails(
  $$update public.transactions set environment = 'PJ' where id = '70000000-0000-0000-0000-000000000002'$$,
  'ambiente não é gravável pelo cliente', '42501');
select tests.assert_fails(
  $$delete from public.transactions$$, 'exclusão física proibida', '42501');

-- Subcategoria de um nível só.
select tests.assert_fails(
  $$insert into public.categories (environment, parent_id, name) values ('PF', 'c0000000-0000-0000-0000-0000000000c3', 'Neta')$$,
  'subcategoria de subcategoria', 'P0001');

-- Arquivamento preserva histórico e bloqueia novos lançamentos.
insert into public.transactions (id, account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
  values ('70000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-0000000000a2', 'despesa',
          'c0000000-0000-0000-0000-0000000000c3', 'Conta de luz', 'debito', 15000, '2026-11-03');
update public.categories set archived_at = now() where id = 'c0000000-0000-0000-0000-0000000000c1';
select tests.assert(
  (select category_id from public.ledger_entries where source_id = '70000000-0000-0000-0000-000000000003')
    = 'c0000000-0000-0000-0000-0000000000c3',
  'histórico mantém categoria arquivada');
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a2', 'despesa', 'c0000000-0000-0000-0000-0000000000c3', 'x', 'pix', 100, '2026-11-04')$$,
  'subcategoria de categoria arquivada', 'P0001');
update public.transactions set description = 'Conta de luz (corrigida)' where id = '70000000-0000-0000-0000-000000000003';

update public.accounts set archived_at = now() where id = 'a0000000-0000-0000-0000-0000000000a1';
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, description, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'receita', 'x', 100, '2026-11-04')$$,
  'conta arquivada', 'P0001');

-- Abertura não pode passar por cima de movimentos existentes.
select tests.assert_fails(
  $$update public.accounts set opening_date = '2026-11-02' where id = 'a0000000-0000-0000-0000-0000000000a2'$$,
  'abertura posterior a movimentos', 'P0001');
select tests.assert_fails(
  $$update public.accounts set environment = 'PJ' where id = 'a0000000-0000-0000-0000-0000000000a2'$$,
  'ambiente da conta imutável', '42501');

rollback;
