-- Reservas, metas e desejos.
--
-- * Reserva real: movimento com conta. Guardar tira do disponível e põe no reservado (total igual);
--   retirar faz o inverso; rendimento manual aumenta reservado e total.
-- * Meta com conta vinculada: seus movimentos são reservas reais daquela conta (o progresso é o
--   próprio reservado da meta, sem contar duas vezes). Meta sem conta é acompanhamento virtual e
--   nunca altera saldo bancário.
-- * Desejo não tem efeito financeiro; pode virar meta.

create type public.reserve_kind as enum ('guardar', 'retirar', 'rendimento');

-- ---------------------------------------------------------------------------
-- Metas
-- ---------------------------------------------------------------------------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  title text not null check (length(btrim(title)) between 1 and 80),
  target_amount bigint not null check (target_amount > 0),
  account_id uuid,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id, environment),
  foreign key (account_id, owner_id, environment)
    references public.accounts (id, owner_id, environment)
);
create index goals_owner_idx on public.goals (owner_id, environment) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Desejos
-- ---------------------------------------------------------------------------
create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  title text not null check (length(btrim(title)) between 1 and 80),
  target_amount bigint check (target_amount is null or target_amount > 0),
  notes text check (notes is null or length(notes) <= 500),
  converted_goal_id uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (converted_goal_id, owner_id, environment)
    references public.goals (id, owner_id, environment)
);
create index wishes_owner_idx on public.wishes (owner_id, environment) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Movimentos de reserva
-- ---------------------------------------------------------------------------
create table public.reserve_movements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  account_id uuid,
  goal_id uuid,
  kind public.reserve_kind not null,
  amount bigint not null check (amount > 0),
  movement_date date not null,
  reason text check (reason is null or length(btrim(reason)) between 1 and 200),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (account_id is not null or goal_id is not null),
  foreign key (account_id, owner_id, environment)
    references public.accounts (id, owner_id, environment),
  foreign key (goal_id, owner_id, environment)
    references public.goals (id, owner_id, environment)
);
create index reserve_movements_account_idx
  on public.reserve_movements (account_id, movement_date) where deleted_at is null;
create index reserve_movements_goal_idx
  on public.reserve_movements (goal_id, movement_date) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Validações
-- ---------------------------------------------------------------------------
create function public.validate_goal()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  saved bigint;
begin
  if tg_op = 'INSERT' then
    if new.account_id is not null then
      perform public.assert_account_accepts_movement(new.account_id, null, true);
    end if;
    return new;
  end if;
  if new.account_id is distinct from old.account_id or new.environment <> old.environment then
    raise exception 'A conta e o ambiente da meta não podem ser alterados' using errcode = 'P0001';
  end if;
  if new.deleted_at is not null and old.deleted_at is null then
    select coalesce(sum(case m.kind when 'retirar' then -m.amount else m.amount end), 0)
      into saved
      from public.reserve_movements m
      where m.goal_id = new.id and m.deleted_at is null;
    if saved <> 0 then
      raise exception 'Retire o valor guardado antes de excluir a meta' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

create function public.validate_wish()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.environment <> old.environment then
      raise exception 'O ambiente do desejo não pode ser alterado' using errcode = 'P0001';
    end if;
    if old.converted_goal_id is not null and new.converted_goal_id is distinct from old.converted_goal_id then
      raise exception 'Desejo já convertido em meta' using errcode = 'P0001';
    end if;
  elsif new.converted_goal_id is not null then
    raise exception 'Use a conversão para vincular uma meta' using errcode = 'P0001';
  end if;
  return new;
end
$$;

-- Antes: deriva ambiente e conta da meta, valida datas e trava conta/meta (concorrência).
create function public.validate_reserve_movement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  g record;
begin
  if tg_op = 'UPDATE' then
    if row(new.account_id, new.goal_id, new.kind, new.environment)
       is distinct from row(old.account_id, old.goal_id, old.kind, old.environment) then
      raise exception 'Conta, meta e tipo do movimento não podem ser alterados' using errcode = 'P0001';
    end if;
  else
    if new.goal_id is not null then
      select gl.environment, gl.account_id, gl.archived_at, gl.deleted_at, gl.title into g
        from public.goals gl where gl.id = new.goal_id for update;
      if not found then
        raise exception 'Meta não encontrada' using errcode = 'P0002';
      end if;
      if g.deleted_at is not null or g.archived_at is not null then
        raise exception 'A meta "%" está arquivada', g.title using errcode = 'P0001';
      end if;
      if g.account_id is not null then
        if new.account_id is null then
          new.account_id := g.account_id;
        elsif new.account_id <> g.account_id then
          raise exception 'A meta "%" está vinculada a outra conta', g.title using errcode = 'P0001';
        end if;
      elsif new.account_id is not null then
        raise exception 'A meta "%" não tem conta vinculada; o acompanhamento é virtual', g.title
          using errcode = 'P0001';
      end if;
      new.environment := g.environment;
    end if;
    if new.account_id is not null then
      select a.environment into new.environment from public.accounts a where a.id = new.account_id;
    end if;
  end if;

  if new.deleted_at is null then
    perform public.assert_not_future(new.movement_date);
    if new.account_id is not null then
      perform public.assert_account_accepts_movement(new.account_id, new.movement_date, tg_op = 'INSERT');
    end if;
  end if;
  if new.account_id is not null then
    perform 1 from public.accounts a where a.id = new.account_id for update;
  end if;
  return new;
end
$$;

-- Depois: saldos resultantes. Reservado da conta e guardado na meta nunca negativos; guardar não
-- pode exceder o disponível da conta.
create function public.check_reserve_balances()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  effect_new bigint;
  effect_old bigint;
  b record;
  goal_saved bigint;
begin
  -- Efeito sobre o disponível: guardar reduz, retirar aumenta, rendimento não muda.
  effect_new := case when new.deleted_at is not null then 0
                     when new.kind = 'guardar' then new.amount
                     when new.kind = 'retirar' then -new.amount else 0 end;
  effect_old := case when tg_op = 'INSERT' or old.deleted_at is not null then 0
                     when old.kind = 'guardar' then old.amount
                     when old.kind = 'retirar' then -old.amount else 0 end;

  if new.account_id is not null then
    select ab.reserved_balance, ab.available_balance into b
      from public.account_balances ab where ab.account_id = new.account_id;
    if b.reserved_balance < 0 then
      raise exception 'Retirada maior que o valor reservado na conta' using errcode = 'P0001';
    end if;
    -- A parte reservada fora de metas também não fica negativa: retirar direto da conta não
    -- pode consumir o dinheiro de uma meta (o progresso dela deixaria de existir no banco).
    if new.goal_id is null and (
      select coalesce(sum(r.amount), 0) from public.reserve_entries r
      where r.account_id = new.account_id and r.goal_id is null) < 0 then
      raise exception 'Retirada maior que a reserva livre da conta; retire pela meta'
        using errcode = 'P0001';
    end if;
    if effect_new > effect_old and b.available_balance < 0 then
      raise exception 'Valor maior que o saldo disponível da conta' using errcode = 'P0001';
    end if;
  end if;

  if new.goal_id is not null then
    select coalesce(sum(case m.kind when 'retirar' then -m.amount else m.amount end), 0)
      into goal_saved
      from public.reserve_movements m
      where m.goal_id = new.goal_id and m.deleted_at is null;
    if goal_saved < 0 then
      raise exception 'Retirada maior que o valor guardado na meta' using errcode = 'P0001';
    end if;
  end if;
  return null;
end
$$;

revoke execute on function public.validate_goal() from public, anon, authenticated;
revoke execute on function public.validate_wish() from public, anon, authenticated;
revoke execute on function public.validate_reserve_movement() from public, anon, authenticated;
revoke execute on function public.check_reserve_balances() from public, anon, authenticated;

create trigger a_guard_deleted before update on public.goals
  for each row execute function public.guard_deleted();
create trigger a_guard_deleted before update on public.wishes
  for each row execute function public.guard_deleted();
create trigger a_guard_deleted before update on public.reserve_movements
  for each row execute function public.guard_deleted();

create trigger b_validate before insert or update on public.goals
  for each row execute function public.validate_goal();
create trigger b_validate before insert or update on public.wishes
  for each row execute function public.validate_wish();
create trigger b_validate before insert or update on public.reserve_movements
  for each row execute function public.validate_reserve_movement();
create trigger y_check_balances after insert or update on public.reserve_movements
  for each row execute function public.check_reserve_balances();

do $$
declare
  t text;
begin
  foreach t in array array['goals', 'wishes', 'reserve_movements'] loop
    execute format('create trigger c_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
    execute format('create trigger z_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (owner_id = (select auth.uid()))', t || '_select_own', t);
    execute format('create policy %I on public.%I for insert to authenticated
                    with check (owner_id = (select auth.uid()))', t || '_insert_own', t);
    execute format('create policy %I on public.%I for update to authenticated
                    using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))',
                   t || '_update_own', t);
  end loop;
end
$$;

grant insert (id, environment, title, target_amount, account_id) on public.goals to authenticated;
grant update (title, target_amount, archived_at, deleted_at) on public.goals to authenticated;

grant insert (id, environment, title, target_amount, notes) on public.wishes to authenticated;
grant update (title, target_amount, notes, converted_goal_id, deleted_at) on public.wishes to authenticated;

-- O ambiente vem da conta ou da meta (trigger, antes do not null e das FKs); o cliente não o define.
grant insert (id, account_id, goal_id, kind, amount, movement_date, reason)
  on public.reserve_movements to authenticated;
grant update (amount, movement_date, reason, deleted_at) on public.reserve_movements to authenticated;

-- ---------------------------------------------------------------------------
-- Conversão de desejo em meta (atômica)
-- ---------------------------------------------------------------------------
create function public.convert_wish_to_goal(
  p_wish_id uuid, p_goal_id uuid, p_title text, p_target bigint, p_account_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  w record;
begin
  select ws.environment, ws.converted_goal_id, ws.deleted_at into w
    from public.wishes ws where ws.id = p_wish_id for update;
  if not found or w.deleted_at is not null then
    raise exception 'Desejo não encontrado' using errcode = 'P0002';
  end if;
  if w.converted_goal_id is not null then
    raise exception 'Desejo já convertido em meta' using errcode = 'P0001';
  end if;
  insert into public.goals (id, environment, title, target_amount, account_id)
    values (coalesce(p_goal_id, gen_random_uuid()), w.environment, p_title, p_target, p_account_id)
    returning id into p_goal_id;
  update public.wishes set converted_goal_id = p_goal_id where id = p_wish_id;
  return p_goal_id;
end
$$;
revoke execute on function public.convert_wish_to_goal(uuid, uuid, text, bigint, uuid) from public, anon;
grant execute on function public.convert_wish_to_goal(uuid, uuid, text, bigint, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Livro-razão: rendimento manual de reserva real aumenta o total da conta.
-- Guardar/retirar não mudam o total (só a divisão disponível/reservado).
-- ---------------------------------------------------------------------------
create or replace view public.ledger_entries
with (security_invoker = true)
as
  select a.owner_id, a.environment, a.id as account_id, a.opening_date as entry_date,
         'saldo_inicial'::text as source, a.id as source_id, a.opening_balance as amount,
         'Saldo inicial'::text as description, null::uuid as category_id,
         null::public.payment_method as payment_method, null::uuid as counterpart_account_id,
         a.created_at
  from public.accounts a
  union all
  select t.owner_id, t.environment, t.account_id, t.actual_date,
         t.kind::text, t.id,
         case t.kind when 'receita' then t.actual_amount else -t.actual_amount end,
         t.description, t.category_id, t.payment_method, null, t.created_at
  from public.transactions t
  where t.deleted_at is null and t.status = 'realizado'
  union all
  select tr.owner_id, a.environment, tr.source_account_id, tr.transfer_date,
         'transferencia_saida', tr.id, -tr.amount,
         coalesce(tr.description, 'Transferência'), null, null, tr.destination_account_id, tr.created_at
  from public.transfers tr join public.accounts a on a.id = tr.source_account_id
  where tr.deleted_at is null
  union all
  select tr.owner_id, a.environment, tr.destination_account_id, tr.transfer_date,
         'transferencia_entrada', tr.id, tr.amount,
         coalesce(tr.description, 'Transferência'), null, null, tr.source_account_id, tr.created_at
  from public.transfers tr join public.accounts a on a.id = tr.destination_account_id
  where tr.deleted_at is null
  union all
  select b.owner_id, a.environment, b.account_id, b.adjustment_date,
         'ajuste', b.id, b.amount, b.reason, null, null, null, b.created_at
  from public.balance_adjustments b join public.accounts a on a.id = b.account_id
  where b.deleted_at is null
  union all
  select ip.owner_id, ip.environment, ip.account_id, ip.payment_date,
         'pagamento_fatura', ip.id, -ip.amount,
         'Fatura ' || c.name || ' ' || to_char(inv.due_date, 'MM/YYYY'),
         null, null, null, ip.created_at
  from public.invoice_payments ip
  join public.card_invoices inv on inv.id = ip.invoice_id
  join public.cards c on c.id = inv.card_id
  where ip.deleted_at is null
  union all
  select m.owner_id, m.environment, m.account_id, m.movement_date,
         'rendimento', m.id, m.amount, coalesce(m.reason, 'Rendimento da reserva'),
         null, null, null, m.created_at
  from public.reserve_movements m
  where m.deleted_at is null and m.kind = 'rendimento' and m.account_id is not null;

-- Movimentos reais de reserva com sinal sobre o reservado (guardar/rendimento +, retirar −).
create view public.reserve_entries
with (security_invoker = true)
as
  select m.owner_id, m.environment, m.account_id, m.goal_id, m.id as movement_id, m.kind,
         m.movement_date,
         case m.kind when 'retirar' then -m.amount else m.amount end as amount
  from public.reserve_movements m
  where m.deleted_at is null and m.account_id is not null;
revoke all on public.reserve_entries from anon, authenticated;
grant select on public.reserve_entries to authenticated;

-- Saldos: total pelo livro-razão; reservado pelos movimentos reais; disponível = total − reservado.
create or replace view public.account_balances
with (security_invoker = true)
as
  with led as (
    select l.account_id, sum(l.amount)::bigint as total
    from public.ledger_entries l group by l.account_id
  ),
  res as (
    select r.account_id, sum(r.amount)::bigint as reserved
    from public.reserve_entries r group by r.account_id
  )
  select a.id as account_id, a.owner_id, a.environment,
         coalesce(led.total, 0)::bigint as total_balance,
         coalesce(res.reserved, 0)::bigint as reserved_balance,
         (coalesce(led.total, 0) - coalesce(res.reserved, 0))::bigint as available_balance
  from public.accounts a
  left join led on led.account_id = a.id
  left join res on res.account_id = a.id;

-- Progresso das metas (reais e virtuais).
create view public.goal_progress
with (security_invoker = true)
as
  select g.id as goal_id, g.owner_id, g.environment, g.title, g.target_amount, g.account_id,
         g.archived_at, g.created_at,
         coalesce(s.saved, 0)::bigint as saved_amount,
         greatest(g.target_amount - coalesce(s.saved, 0), 0)::bigint as remaining_amount
  from public.goals g
  left join (
    select m.goal_id, sum(case m.kind when 'retirar' then -m.amount else m.amount end) as saved
    from public.reserve_movements m
    where m.deleted_at is null and m.goal_id is not null
    group by m.goal_id
  ) s on s.goal_id = g.id
  where g.deleted_at is null;
revoke all on public.goal_progress from anon, authenticated;
grant select on public.goal_progress to authenticated;

-- Abertura da conta não pode passar por cima de movimentos de reserva.
create or replace function public.validate_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.environment <> old.environment then
      raise exception 'O ambiente da conta não pode ser alterado' using errcode = 'P0001';
    end if;
    if new.opening_date > old.opening_date and (
      exists (
        select 1 from public.ledger_entries l
        where l.account_id = new.id and l.source <> 'saldo_inicial' and l.entry_date < new.opening_date)
      or exists (
        select 1 from public.reserve_movements m
        where m.account_id = new.id and m.deleted_at is null and m.movement_date < new.opening_date)
    ) then
      raise exception 'Há movimentos anteriores à nova data de abertura' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Projeção passa a partir do saldo disponível (reservas ficam fora do caixa do mês).
-- ---------------------------------------------------------------------------
create or replace function public.month_overview(p_environment public.environment, p_month date)
returns table (
  current_balance bigint,
  income_received bigint,
  income_pending bigint,
  expenses_month bigint,
  expenses_pending bigint,
  invoices_pending bigint,
  overdue_count integer,
  projected_balance bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', p_month)::date as m_start,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m_end,
           public.today_sp() as today
  ),
  bal as (
    select coalesce(sum(l.amount), 0)::bigint as now_total,
           coalesce(sum(l.amount) filter (where l.entry_date <= b.m_end), 0)::bigint as at_end
    from bounds b left join public.ledger_entries l on l.environment = p_environment
  ),
  res as (
    select coalesce(sum(r.amount), 0)::bigint as now_reserved,
           coalesce(sum(r.amount) filter (where r.movement_date <= b.m_end), 0)::bigint as at_end
    from bounds b left join public.reserve_entries r on r.environment = p_environment
  ),
  pend as (
    select
      coalesce(sum(t.planned_amount) filter (where t.kind = 'receita' and t.planned_date between b.m_start and b.m_end), 0)::bigint as inc_month,
      coalesce(sum(t.planned_amount) filter (where t.kind = 'despesa' and t.planned_date between b.m_start and b.m_end), 0)::bigint as exp_month,
      coalesce(sum(case t.kind when 'receita' then t.planned_amount else -t.planned_amount end)
               filter (where t.planned_date <= b.m_end), 0)::bigint as net_until_end,
      count(*) filter (where t.planned_date < b.today)::int as overdue
    from bounds b
    left join public.transactions t
      on t.environment = p_environment and t.status = 'previsto' and t.deleted_at is null
  ),
  inv as (
    select
      coalesce(sum(i.total_amount) filter (where i.due_date between b.m_start and b.m_end), 0)::bigint as due_month,
      coalesce(sum(i.total_amount) filter (where i.due_date <= b.m_end), 0)::bigint as due_until_end
    from bounds b
    left join public.invoice_summaries i
      on i.environment = p_environment and i.payment_id is null and i.total_amount > 0
  ),
  realized as (
    select
      coalesce((select sum(t.actual_amount) from public.transactions t
                where t.environment = p_environment and t.kind = 'receita' and t.status = 'realizado'
                  and t.deleted_at is null and t.actual_date between b.m_start and b.m_end), 0)::bigint as inc,
      coalesce((select sum(e.amount) from public.expense_entries e
                where e.environment = p_environment and e.entry_date between b.m_start and b.m_end), 0)::bigint as exp
    from bounds b
  )
  select
    bal.now_total - res.now_reserved,
    realized.inc,
    pend.inc_month,
    realized.exp,
    pend.exp_month,
    inv.due_month,
    pend.overdue,
    case when b.m_end < b.today then bal.at_end - res.at_end
         else bal.now_total - res.now_reserved + pend.net_until_end - inv.due_until_end end
  from bounds b, bal, res, pend, inv, realized
$$;
