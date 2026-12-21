-- Dados fictícios cobrindo todas as tabelas, criados pelos fluxos normais (como a usuária).
select tests.create_user('00000000-0000-0000-0000-0000000000b1', 'marina@exemplo.test');
begin;
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000b1', 'PF', 'Inter', 'Inter PF', 300000, '2026-01-01'),
  ('a0000000-0000-0000-0000-0000000000b2', 'PJ', 'Nubank', 'Nubank PJ', 250000, '2026-01-01');
insert into public.categories (id, environment, name) values
  ('c0000000-0000-0000-0000-0000000000b1', 'PF', 'Casa');
insert into public.transactions (account_id, kind, category_id, description, payment_method, actual_amount, actual_date)
  values ('a0000000-0000-0000-0000-0000000000b1', 'despesa', 'c0000000-0000-0000-0000-0000000000b1', 'Feira', 'pix', 4550, '2026-12-01');
insert into public.transactions (id, account_id, kind, description, actual_amount, actual_date, invoice_tax_status)
  values ('70000000-0000-0000-0000-0000000000b1', 'a0000000-0000-0000-0000-0000000000b2', 'receita', 'Cliente fictício', 500000, '2026-12-02', 'pendente');
update public.transactions set deleted_at = now() where id = '70000000-0000-0000-0000-0000000000b1';
insert into public.transfers (source_account_id, destination_account_id, amount, transfer_date)
  values ('a0000000-0000-0000-0000-0000000000b2', 'a0000000-0000-0000-0000-0000000000b1', 20000, '2026-12-03');
insert into public.balance_adjustments (account_id, amount, adjustment_date, reason)
  values ('a0000000-0000-0000-0000-0000000000b1', -1000, '2026-12-04', 'Tarifa bancária');
insert into public.cards (id, environment, name, bank, closing_day, due_day)
  values ('ca000000-0000-0000-0000-0000000000b1', 'PF', 'Inter Black', 'Inter', 1, 10);
insert into public.card_purchases (card_id, category_id, description, purchase_date, amount, installments)
  values ('ca000000-0000-0000-0000-0000000000b1', 'c0000000-0000-0000-0000-0000000000b1', 'Geladeira', '2026-11-15', 300001, 3);
insert into public.invoice_payments (invoice_id, account_id, amount, payment_date)
  select id, 'a0000000-0000-0000-0000-0000000000b1', 100001, '2026-12-05' from public.card_invoices
  where reference_month = '2026-12-01';
insert into public.recurrence_rules (account_id, kind, category_id, description, payment_method, amount, start_date)
  values ('a0000000-0000-0000-0000-0000000000b1', 'despesa', 'c0000000-0000-0000-0000-0000000000b1', 'Internet', 'pix', 12000, '2027-01-10');
select public.generate_occurrences('2027-06-30');
select public.set_category_budget('c0000000-0000-0000-0000-0000000000b1', '2026-12-01', 80000, 'futuros');
insert into public.goals (id, environment, title, target_amount, account_id)
  values ('90000000-0000-0000-0000-0000000000b1', 'PF', 'Emergência', 1000000, 'a0000000-0000-0000-0000-0000000000b1');
insert into public.reserve_movements (goal_id, kind, amount, movement_date)
  values ('90000000-0000-0000-0000-0000000000b1', 'guardar', 50000, '2026-12-06');
insert into public.reserve_movements (account_id, kind, amount, movement_date, reason)
  values ('a0000000-0000-0000-0000-0000000000b1', 'rendimento', 50, '2026-12-07', 'Rendimento');
insert into public.wishes (environment, title, target_amount) values ('PF', 'Bicicleta', 300000);
commit;
