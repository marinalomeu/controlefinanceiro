-- Reservas, metas e desejos.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'marina@exemplo.test');
select tests.create_user('00000000-0000-0000-0000-00000000000b', 'intrusa@exemplo.test');
select tests.login_as('00000000-0000-0000-0000-00000000000a');

insert into public.accounts (id, environment, bank, name, opening_balance, opening_date) values
  ('a0000000-0000-0000-0000-0000000000a1', 'PF', 'Inter', 'Inter PF', 700000, '2026-01-01'),
  ('a0000000-0000-0000-0000-0000000000a2', 'PJ', 'Nubank', 'Nubank PJ', 100000, '2026-01-01');

-- Critério: 2000 disponíveis e 5000 reservados → card 2000, total 7000.
insert into public.reserve_movements (id, account_id, kind, amount, movement_date, reason)
  values ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1',
          'guardar', 500000, '2026-06-01', 'Reserva de emergência');
select tests.assert(
  (select row(available_balance, reserved_balance, total_balance) from public.account_balances
   where account_id = 'a0000000-0000-0000-0000-0000000000a1')
    = row(200000::bigint, 500000::bigint, 700000::bigint),
  'guardar reduz disponível e aumenta reservado sem mudar total');
select tests.assert(
  (select environment from public.reserve_movements where id = 'b0000000-0000-0000-0000-000000000001') = 'PF',
  'ambiente derivado da conta');

-- Rendimento manual de 50 eleva total a 7050; disponível segue 2000.
insert into public.reserve_movements (id, account_id, kind, amount, movement_date)
  values ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-0000000000a1',
          'rendimento', 5000, '2026-07-01');
select tests.assert(
  (select row(available_balance, reserved_balance, total_balance) from public.account_balances
   where account_id = 'a0000000-0000-0000-0000-0000000000a1')
    = row(200000::bigint, 505000::bigint, 705000::bigint),
  'rendimento aumenta reservado e total');
select tests.assert(
  (select count(*) from public.account_statement('a0000000-0000-0000-0000-0000000000a1', '2026-07-01', '2026-07-31')
   where source = 'rendimento' and amount = 5000 and running_balance = 705000) = 1,
  'rendimento aparece no extrato');
select tests.assert(
  (select income_received from public.month_overview('PF', '2026-07-01')) = 0,
  'rendimento não é receita do mês');

-- Retirada inverte.
insert into public.reserve_movements (id, account_id, kind, amount, movement_date)
  values ('b0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-0000000000a1',
          'retirar', 100000, public.today_sp());
select tests.assert(
  (select row(available_balance, reserved_balance, total_balance) from public.account_balances
   where account_id = 'a0000000-0000-0000-0000-0000000000a1')
    = row(300000::bigint, 405000::bigint, 705000::bigint),
  'retirar devolve ao disponível');

-- Limites: guardar acima do disponível, retirar acima do reservado, data futura.
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'guardar', 300001, '2026-12-01')$$,
  'guardar não excede o disponível', 'P0001');
insert into public.reserve_movements (account_id, kind, amount, movement_date)
  values ('a0000000-0000-0000-0000-0000000000a1', 'guardar', 1, '2026-12-01');
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'retirar', 405002, '2026-12-01')$$,
  'retirar não excede o reservado', 'P0001');
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'guardar', 100, public.today_sp() + 1)$$,
  'movimento de reserva não pode ser futuro', 'P0001');
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'guardar', 0, '2026-12-01')$$,
  'valor positivo', '23514');
-- Excluir o guardar original deixaria o reservado negativo.
select tests.assert_fails(
  $$update public.reserve_movements set deleted_at = now() where id = 'b0000000-0000-0000-0000-000000000001'$$,
  'exclusão não deixa reservado negativo', 'P0001');
-- Aumentar a retirada além do reservado também falha; diminuir funciona.
select tests.assert_fails(
  $$update public.reserve_movements set amount = 600000 where id = 'b0000000-0000-0000-0000-000000000003'$$,
  'edição não deixa reservado negativo', 'P0001');
update public.reserve_movements set amount = 50000 where id = 'b0000000-0000-0000-0000-000000000003';
select tests.assert(
  (select reserved_balance from public.account_balances where account_id = 'a0000000-0000-0000-0000-0000000000a1') = 455001,
  'edição recalcula reservado');
select tests.assert_fails(
  $$update public.reserve_movements set kind = 'guardar' where id = 'b0000000-0000-0000-0000-000000000003'$$,
  'tipo não é editável', '42501');

-- Meta virtual: 7500 com aporte 500 mostra 7000 restantes e não altera banco.
insert into public.goals (id, environment, title, target_amount)
  values ('90000000-0000-0000-0000-000000000001', 'PF', 'Viagem', 750000);
insert into public.reserve_movements (id, goal_id, kind, amount, movement_date)
  values ('b0000000-0000-0000-0000-000000000010', '90000000-0000-0000-0000-000000000001', 'guardar', 50000, public.today_sp());
select tests.assert(
  (select row(saved_amount, remaining_amount) from public.goal_progress where goal_id = '90000000-0000-0000-0000-000000000001')
    = row(50000::bigint, 700000::bigint),
  'meta 7500 com aporte 500 mostra 7000 restantes');
select tests.assert(
  (select sum(total_balance) from public.account_balances) = 805000
  and (select sum(reserved_balance) from public.account_balances) = 455001,
  'meta virtual não altera saldos bancários');
select tests.assert_fails(
  $$insert into public.reserve_movements (goal_id, account_id, kind, amount, movement_date)
    values ('90000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000a1', 'guardar', 100, '2026-12-01')$$,
  'meta virtual não movimenta conta', 'P0001');
select tests.assert_fails(
  $$insert into public.reserve_movements (goal_id, kind, amount, movement_date)
    values ('90000000-0000-0000-0000-000000000001', 'retirar', 50001, '2026-12-01')$$,
  'retirada não excede o guardado na meta', 'P0001');

-- Meta vinculada: movimento usa a conta da meta; progresso é parte do reservado (sem duplicar).
insert into public.goals (id, environment, title, target_amount, account_id)
  values ('90000000-0000-0000-0000-000000000002', 'PF', 'Carro', 1000000, 'a0000000-0000-0000-0000-0000000000a1');
insert into public.reserve_movements (id, goal_id, kind, amount, movement_date)
  values ('b0000000-0000-0000-0000-000000000020', '90000000-0000-0000-0000-000000000002', 'guardar', 100000, public.today_sp());
select tests.assert(
  (select account_id from public.reserve_movements where id = 'b0000000-0000-0000-0000-000000000020')
    = 'a0000000-0000-0000-0000-0000000000a1',
  'movimento herda a conta da meta');
select tests.assert(
  (select row(available_balance, reserved_balance, total_balance) from public.account_balances
   where account_id = 'a0000000-0000-0000-0000-0000000000a1')
    = row(149999::bigint, 555001::bigint, 705000::bigint)
  and (select saved_amount from public.goal_progress where goal_id = '90000000-0000-0000-0000-000000000002') = 100000,
  'aporte em meta vinculada reserva na conta uma única vez');
-- Reserva livre da conta é 455001; os 100000 da meta não podem sair por retirada direta.
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'retirar', 455002, '2026-12-01')$$,
  'retirada direta não consome dinheiro da meta', 'P0001');
select tests.assert_fails(
  $$insert into public.reserve_movements (goal_id, account_id, kind, amount, movement_date)
    values ('90000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-0000000000a2', 'guardar', 100, '2026-12-01')$$,
  'meta vinculada não aceita outra conta', 'P0001');
select tests.assert_fails(
  $$insert into public.goals (environment, title, target_amount, account_id)
    values ('PJ', 'Errada', 100, 'a0000000-0000-0000-0000-0000000000a1')$$,
  'meta PJ não vincula conta PF', '23503');
select tests.assert_fails(
  $$update public.goals set account_id = null where id = '90000000-0000-0000-0000-000000000002'$$,
  'conta da meta não é editável', '42501');

-- Meta com saldo não pode ser excluída; arquivada não recebe aportes.
select tests.assert_fails(
  $$update public.goals set deleted_at = now() where id = '90000000-0000-0000-0000-000000000002'$$,
  'meta com saldo não é excluída', 'P0001');
update public.goals set archived_at = now() where id = '90000000-0000-0000-0000-000000000001';
select tests.assert_fails(
  $$insert into public.reserve_movements (goal_id, kind, amount, movement_date)
    values ('90000000-0000-0000-0000-000000000001', 'guardar', 100, '2026-12-01')$$,
  'meta arquivada não recebe aporte', 'P0001');

-- Projeção parte do disponível.
select tests.assert(
  (select current_balance from public.month_overview('PF', public.today_sp())) = 149999,
  'saldo do resumo é o disponível');
select tests.assert(
  (select projected_balance from public.month_overview('PF', '2026-06-01')) = 200000,
  'mês passado: disponível no fim do mês desconta reservado da época');

-- Desejos: não afetam caixa; conversão atômica em meta.
insert into public.wishes (id, environment, title, target_amount)
  values ('d0000000-0000-0000-0000-000000000001', 'PF', 'Bicicleta', 300000);
select tests.assert(
  (select sum(total_balance) from public.account_balances) = 805000, 'desejo não afeta caixa');
select public.convert_wish_to_goal('d0000000-0000-0000-0000-000000000001',
  '90000000-0000-0000-0000-000000000003', 'Bicicleta', 300000, null);
select tests.assert(
  (select converted_goal_id from public.wishes where id = 'd0000000-0000-0000-0000-000000000001')
    = '90000000-0000-0000-0000-000000000003'
  and (select remaining_amount from public.goal_progress where goal_id = '90000000-0000-0000-0000-000000000003') = 300000,
  'desejo vira meta');
select tests.assert_fails(
  $$select public.convert_wish_to_goal('d0000000-0000-0000-0000-000000000001', null, 'De novo', 100, null)$$,
  'desejo não converte duas vezes', 'P0001');
select tests.assert_fails(
  $$insert into public.wishes (environment, title, converted_goal_id)
    values ('PF', 'Atalho', '90000000-0000-0000-0000-000000000003')$$,
  'conversão só pela função', '42501');

-- Auditoria.
select tests.assert(
  (select count(*) from public.audit_events where entity = 'reserve_movements') >= 5
  and (select count(*) from public.audit_events where entity = 'goals') >= 3,
  'movimentos e metas auditados');

-- Isolamento: outra usuária não vê nem movimenta.
select tests.login_as('00000000-0000-0000-0000-00000000000b');
select tests.assert(
  (select count(*) from public.goals) + (select count(*) from public.wishes)
  + (select count(*) from public.reserve_movements) + (select count(*) from public.goal_progress) = 0,
  'outra usuária não vê reservas, metas nem desejos');
select tests.assert_fails(
  $$insert into public.reserve_movements (account_id, kind, amount, movement_date)
    values ('a0000000-0000-0000-0000-0000000000a1', 'retirar', 1, '2026-12-01')$$,
  'outra usuária não movimenta reserva alheia');
select tests.assert_fails(
  $$insert into public.reserve_movements (goal_id, kind, amount, movement_date)
    values ('90000000-0000-0000-0000-000000000002', 'retirar', 1, '2026-12-01')$$,
  'outra usuária não movimenta meta alheia');

rollback;
