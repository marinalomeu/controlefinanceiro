-- Isolamento entre usuárias e bloqueio de anônimos.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'a@exemplo.test');
select tests.create_user('00000000-0000-0000-0000-00000000000b', 'b@exemplo.test');

select tests.login_as('00000000-0000-0000-0000-00000000000a');
insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PF', 'Inter', 'Conta A', 100000, '2026-10-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000c1', 'PF', 'Categoria A');
insert into public.transactions (id, account_id, kind, description, actual_amount, actual_date) values
  ('70000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1', 'receita', 'Receita A', 100, '2026-11-01');

-- B não lê nada de A.
select tests.login_as('00000000-0000-0000-0000-00000000000b');
select tests.assert((select count(*) from public.accounts) = 0, 'B não vê contas de A');
select tests.assert((select count(*) from public.categories) = 0, 'B não vê categorias de A');
select tests.assert((select count(*) from public.transactions) = 0, 'B não vê lançamentos de A');
select tests.assert((select count(*) from public.ledger_entries) = 0, 'B não vê livro-razão de A');
select tests.assert((select count(*) from public.account_balances) = 0, 'B não vê saldos de A');
select tests.assert((select count(*) from public.account_statement(
  'a0000000-0000-0000-0000-0000000000a1', '2000-01-01', '2100-01-01')) = 0, 'B não vê extrato de A');

-- B não altera dados de A (RLS filtra: zero linhas afetadas).
update public.accounts set name = 'hackeada' where id = 'a0000000-0000-0000-0000-0000000000a1';
update public.transactions set deleted_at = now() where id = '70000000-0000-0000-0000-000000000001';

-- B não consegue lançar na conta de A nem se passar por A.
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, description, actual_amount, actual_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'receita', 'invasão', 100, '2026-11-01')$$,
  'B não lança em conta de A');
select tests.assert_fails(
  $$insert into public.accounts (owner_id, environment, bank, name, opening_date)
    values ('00000000-0000-0000-0000-00000000000a', 'PF', 'x', 'x', '2026-01-01')$$,
  'B não define owner_id', '42501');

-- B cria a própria conta e não transfere para conta de A.
insert into public.accounts (id, environment, bank, name, opening_date) values
  ('b0000000-0000-0000-0000-0000000000b1', 'PF', 'Itaú', 'Conta B', '2026-10-01');
select tests.assert_fails(
  $$insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date)
    values ('b0000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-0000000000a1', 10, '2026-11-01')$$,
  'B não transfere para A', 'P0002');
select tests.assert_fails(
  $$insert into public.transactions (account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
    values ('b0000000-0000-0000-0000-0000000000b1', 'despesa', 'c0000000-0000-0000-0000-0000000000c1', 'x', 'pix', 10, '2026-11-01')$$,
  'B não usa categoria de A', '23503');

-- Dados de A intactos.
reset role;
select tests.login_as('00000000-0000-0000-0000-00000000000a');
select tests.assert((select name from public.accounts) = 'Conta A', 'conta de A intacta');
select tests.assert((select deleted_at is null from public.transactions), 'lançamento de A intacto');
select tests.assert(
  (select available_balance from public.account_balances) = 100100, 'saldo de A intacto');

-- Anônimo não lê nem escreve.
reset role;
select tests.login_anon();
select tests.assert_fails($$select 1 from public.accounts$$, 'anon não lê contas', '42501');
select tests.assert_fails($$select 1 from public.ledger_entries$$, 'anon não lê livro-razão', '42501');
select tests.assert_fails($$select 1 from public.account_balances$$, 'anon não lê saldos', '42501');
select tests.assert_fails(
  $$select public.account_statement('a0000000-0000-0000-0000-0000000000a1', '2000-01-01', '2100-01-01')$$,
  'anon não executa extrato', '42501');
select tests.assert_fails(
  $$insert into public.accounts (environment, bank, name, opening_date) values ('PF', 'x', 'x', '2026-01-01')$$,
  'anon não cria conta', '42501');

rollback;
