-- Planejamento: previsões únicas e recorrentes, confirmação manual, projeção, pendências e limites.
--
-- * Previsão = transactions com status 'previsto' (planned_amount/planned_date). Não afeta caixa.
-- * Confirmar grava actual_* e status 'realizado', preservando a previsão.
-- * 'atrasado' é derivado (previsto com planned_date < hoje).
-- * Recorrência gera ocorrências idempotentes (unique recurrence_id + occurrence_date); ocorrência
--   excluída não volta. Alterar "esta e futuras" encerra a regra e cria outra; realizadas ficam.
-- * Limite mensal por categoria principal, vigente até nova alteração.

create type public.recurrence_frequency as enum ('mensal', 'anual');

create table public.recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  account_id uuid not null,
  kind public.transaction_kind not null,
  category_id uuid,
  description text not null check (length(btrim(description)) between 1 and 140),
  payment_method public.payment_method,
  amount bigint not null check (amount > 0),
  is_estimate boolean not null default false,
  frequency public.recurrence_frequency not null default 'mensal',
  start_date date not null,
  end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (account_id, owner_id, environment) references public.accounts (id, owner_id, environment),
  foreign key (category_id, owner_id, environment)
    references public.categories (id, owner_id, environment),
  check (kind = 'receita' or (category_id is not null and payment_method is not null)),
  check (kind = 'despesa' or (category_id is null and payment_method is null)),
  check (payment_method is distinct from 'credito')
);
create index recurrence_rules_owner_idx on public.recurrence_rules (owner_id, environment);

alter table public.transactions
  add column recurrence_id uuid,
  add column occurrence_date date,
  add column is_estimate boolean not null default false,
  add foreign key (recurrence_id, owner_id) references public.recurrence_rules (id, owner_id),
  add check ((recurrence_id is null) = (occurrence_date is null)),
  add check (status <> 'previsto' or (actual_amount is null and actual_date is null));
create unique index transactions_occurrence_unique
  on public.transactions (recurrence_id, occurrence_date) where recurrence_id is not null;
create index transactions_planned_idx
  on public.transactions (owner_id, environment, planned_date) where deleted_at is null and status = 'previsto';

-- ---------------------------------------------------------------------------
-- Regras de transição de status e preservação da previsão
-- ---------------------------------------------------------------------------
create function public.validate_transaction_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'cancelado' then
      raise exception 'Lançamento não pode nascer cancelado' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- A previsão só muda enquanto o lançamento está previsto.
  if row(new.planned_amount, new.planned_date) is distinct from row(old.planned_amount, old.planned_date)
     and not (old.status = 'previsto' and new.status = 'previsto') then
    raise exception 'A previsão só pode ser alterada antes da confirmação' using errcode = 'P0001';
  end if;
  if new.status <> old.status then
    if old.planned_amount is null then
      raise exception 'Lançamento sem previsão não muda de status' using errcode = 'P0001';
    end if;
    if not (
      (old.status = 'previsto' and new.status in ('realizado', 'cancelado'))
      or (old.status in ('realizado', 'cancelado') and new.status = 'previsto')
    ) then
      raise exception 'Transição de status inválida' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;
revoke execute on function public.validate_transaction_status() from public, anon, authenticated;

create trigger b_validate_status before insert or update on public.transactions
  for each row execute function public.validate_transaction_status();

grant insert (recurrence_id, occurrence_date, is_estimate) on public.transactions to authenticated;
grant update (status, planned_amount, planned_date, is_estimate) on public.transactions to authenticated;

-- ---------------------------------------------------------------------------
-- Regras de recorrência
-- ---------------------------------------------------------------------------
create function public.validate_recurrence_rule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select a.environment into new.environment from public.accounts a where a.id = new.account_id;
  if tg_op = 'UPDATE' then
    if row(new.account_id, new.kind, new.category_id, new.description, new.payment_method, new.amount,
           new.is_estimate, new.frequency, new.start_date)
       is distinct from
       row(old.account_id, old.kind, old.category_id, old.description, old.payment_method, old.amount,
           old.is_estimate, old.frequency, old.start_date) then
      raise exception 'Regra de recorrência não é editada; encerre e crie outra' using errcode = 'P0001';
    end if;
  else
    perform public.assert_account_accepts_movement(new.account_id, null, true);
  end if;
  return new;
end
$$;
revoke execute on function public.validate_recurrence_rule() from public, anon, authenticated;

create trigger b_validate before insert or update on public.recurrence_rules
  for each row execute function public.validate_recurrence_rule();
create trigger c_updated_at before update on public.recurrence_rules
  for each row execute function public.set_updated_at();
create trigger z_audit after insert or update or delete on public.recurrence_rules
  for each row execute function public.audit_row();

alter table public.recurrence_rules enable row level security;
revoke all on public.recurrence_rules from anon, authenticated;
grant select on public.recurrence_rules to authenticated;
grant insert (id, account_id, kind, category_id, description, payment_method, amount, is_estimate,
              frequency, start_date, end_date)
  on public.recurrence_rules to authenticated;
grant update (end_date) on public.recurrence_rules to authenticated;
create policy recurrence_rules_select_own on public.recurrence_rules for select to authenticated
  using (owner_id = (select auth.uid()));
create policy recurrence_rules_insert_own on public.recurrence_rules for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy recurrence_rules_update_own on public.recurrence_rules for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Datas de ocorrência de uma regra (sem deriva: sempre a partir da data inicial;
-- dia inexistente vira o último dia do mês).
create function public.recurrence_dates(p_rule public.recurrence_rules, p_until date)
returns setof date
language sql
immutable
set search_path = ''
as $$
  select d::date
  from generate_series(0, 1200) as k,
       lateral (select case p_rule.frequency
                         when 'mensal' then p_rule.start_date + make_interval(months => k)
                         else p_rule.start_date + make_interval(years => k)
                       end as d) x
  where x.d <= least(p_until, coalesce(p_rule.end_date, p_until))
$$;
revoke execute on function public.recurrence_dates(public.recurrence_rules, date) from public, anon;
grant execute on function public.recurrence_dates(public.recurrence_rules, date) to authenticated;

-- Gera ocorrências pendentes até p_until. Idempotente: ocorrência existente (inclusive excluída)
-- não é recriada. Regras com conta ou categoria arquivada não geram novas ocorrências.
create function public.generate_occurrences(p_until date)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  created integer := 0;
  n integer;
  r public.recurrence_rules;
begin
  if p_until > public.today_sp() + interval '5 years' then
    raise exception 'Horizonte de planejamento muito distante' using errcode = 'P0001';
  end if;
  for r in
    select rr.* from public.recurrence_rules rr
    join public.accounts a on a.id = rr.account_id and a.archived_at is null
    left join public.categories c on c.id = rr.category_id
    left join public.categories p on p.id = c.parent_id
    where rr.owner_id = auth.uid()
      and rr.start_date <= p_until
      and (rr.end_date is null or rr.end_date >= rr.start_date)
      and c.archived_at is null and p.archived_at is null
  loop
    insert into public.transactions (account_id, kind, category_id, description, payment_method, status,
                                     planned_amount, planned_date, is_estimate, recurrence_id, occurrence_date)
    select r.account_id, r.kind, r.category_id, r.description, r.payment_method, 'previsto',
           r.amount, d, r.is_estimate, r.id, d
    from public.recurrence_dates(r, p_until) d
    on conflict (recurrence_id, occurrence_date) where recurrence_id is not null do nothing;
    get diagnostics n = row_count;
    created := created + n;
  end loop;
  return created;
end
$$;
revoke execute on function public.generate_occurrences(date) from public, anon;
grant execute on function public.generate_occurrences(date) to authenticated;

-- Encerra a recorrência a partir de uma data: ocorrências pendentes dali em diante são removidas
-- (exclusão lógica); realizadas e anteriores ficam.
create function public.end_recurrence(p_rule_id uuid, p_from date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.recurrence_rules set end_date = p_from - 1 where id = p_rule_id;
  if not found then
    raise exception 'Recorrência não encontrada' using errcode = 'P0002';
  end if;
  update public.transactions set deleted_at = now()
  where recurrence_id = p_rule_id and status = 'previsto' and deleted_at is null
    and occurrence_date >= p_from;
end
$$;
revoke execute on function public.end_recurrence(uuid, date) from public, anon;
grant execute on function public.end_recurrence(uuid, date) to authenticated;

-- Altera "esta e as futuras": encerra a regra a partir da ocorrência e cria uma nova regra com os
-- novos dados, gerando suas ocorrências até o mesmo horizonte. Tudo numa transação.
create function public.update_recurrence_from(
  p_transaction_id uuid,
  p_account_id uuid,
  p_category_id uuid,
  p_description text,
  p_payment_method public.payment_method,
  p_amount bigint,
  p_is_estimate boolean,
  p_start_date date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  t public.transactions;
  old_rule public.recurrence_rules;
  new_id uuid := gen_random_uuid();
  horizon date;
begin
  select * into t from public.transactions where id = p_transaction_id and deleted_at is null;
  if not found or t.recurrence_id is null then
    raise exception 'Ocorrência de recorrência não encontrada' using errcode = 'P0002';
  end if;
  if t.status <> 'previsto' then
    raise exception 'Somente ocorrências previstas podem iniciar uma alteração' using errcode = 'P0001';
  end if;
  select * into old_rule from public.recurrence_rules where id = t.recurrence_id;
  select greatest(max(occurrence_date), p_start_date) into horizon
    from public.transactions where recurrence_id = old_rule.id;

  perform public.end_recurrence(old_rule.id, t.occurrence_date);
  insert into public.recurrence_rules (id, account_id, kind, category_id, description, payment_method,
                                       amount, is_estimate, frequency, start_date, end_date)
  values (new_id, p_account_id, old_rule.kind, p_category_id, p_description, p_payment_method,
          p_amount, p_is_estimate, old_rule.frequency, p_start_date, old_rule.end_date);
  perform public.generate_occurrences(horizon);
  return new_id;
end
$$;
revoke execute on function public.update_recurrence_from(uuid, uuid, uuid, text, public.payment_method, bigint, boolean, date)
  from public, anon;
grant execute on function public.update_recurrence_from(uuid, uuid, uuid, text, public.payment_method, bigint, boolean, date)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Projeção e pendências
-- ---------------------------------------------------------------------------

-- Resumo de um mês de um ambiente. Projeção = saldo atual + previstos pendentes (inclusive
-- atrasados) + faturas não pagas com vencimento até o fim do mês. Mês passado: saldo realizado.
create function public.month_overview(p_environment public.environment, p_month date)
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
    bal.now_total,
    realized.inc,
    pend.inc_month,
    realized.exp,
    pend.exp_month,
    inv.due_month,
    pend.overdue,
    case when b.m_end < b.today then bal.at_end
         else bal.now_total + pend.net_until_end - inv.due_until_end end
  from bounds b, bal, pend, inv, realized
$$;
revoke execute on function public.month_overview(public.environment, date) from public, anon;
grant execute on function public.month_overview(public.environment, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Limites mensais por categoria principal
-- ---------------------------------------------------------------------------
create table public.category_budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  category_id uuid not null,
  start_month date not null check (extract(day from start_month) = 1),
  -- null = sem limite a partir deste mês.
  amount bigint check (amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, start_month),
  foreign key (category_id, owner_id, environment)
    references public.categories (id, owner_id, environment)
);

create function public.validate_budget()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select c.environment into new.environment from public.categories c where c.id = new.category_id;
  if exists (select 1 from public.categories c where c.id = new.category_id and c.parent_id is not null) then
    raise exception 'Limite é definido na categoria principal' using errcode = 'P0001';
  end if;
  return new;
end
$$;
revoke execute on function public.validate_budget() from public, anon, authenticated;

create trigger b_validate before insert or update on public.category_budgets
  for each row execute function public.validate_budget();
create trigger c_updated_at before update on public.category_budgets
  for each row execute function public.set_updated_at();
create trigger z_audit after insert or update or delete on public.category_budgets
  for each row execute function public.audit_row();

alter table public.category_budgets enable row level security;
revoke all on public.category_budgets from anon, authenticated;
grant select, delete on public.category_budgets to authenticated;
grant insert (category_id, start_month, amount) on public.category_budgets to authenticated;
grant update (amount) on public.category_budgets to authenticated;
create policy category_budgets_select_own on public.category_budgets for select to authenticated
  using (owner_id = (select auth.uid()));
create policy category_budgets_insert_own on public.category_budgets for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy category_budgets_update_own on public.category_budgets for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy category_budgets_delete_own on public.category_budgets for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Limite vigente de uma categoria num mês (null = sem limite).
create function public.budget_for(p_category_id uuid, p_month date)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select b.amount from public.category_budgets b
  where b.category_id = p_category_id and b.start_month <= date_trunc('month', p_month)::date
  order by b.start_month desc limit 1
$$;
revoke execute on function public.budget_for(uuid, date) from public, anon;
grant execute on function public.budget_for(uuid, date) to authenticated;

-- Define o limite. scope 'mes': só o mês informado (o seguinte volta ao valor anterior);
-- scope 'futuros': o mês e todos os seguintes (alterações futuras já feitas são substituídas).
create function public.set_category_budget(p_category_id uuid, p_month date, p_amount bigint, p_scope text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  m date := date_trunc('month', p_month)::date;
  next_m date := (date_trunc('month', p_month) + interval '1 month')::date;
  previous bigint := public.budget_for(p_category_id, p_month);
  next_has_row boolean;
begin
  if p_scope not in ('mes', 'futuros') then
    raise exception 'Escopo inválido' using errcode = 'P0001';
  end if;
  if p_amount is not null and p_amount <= 0 then
    raise exception 'Limite deve ser positivo' using errcode = 'P0001';
  end if;
  if p_scope = 'futuros' then
    delete from public.category_budgets where category_id = p_category_id and start_month > m;
  else
    select exists (select 1 from public.category_budgets where category_id = p_category_id and start_month = next_m)
      into next_has_row;
    if not next_has_row then
      insert into public.category_budgets (category_id, start_month, amount) values (p_category_id, next_m, previous);
    end if;
  end if;
  insert into public.category_budgets (category_id, start_month, amount) values (p_category_id, m, p_amount)
    on conflict (category_id, start_month) do update set amount = excluded.amount;
end
$$;
revoke execute on function public.set_category_budget(uuid, date, bigint, text) from public, anon;
grant execute on function public.set_category_budget(uuid, date, bigint, text) to authenticated;

-- Consumo por categoria principal no mês: realizado (conta + cartão pela data da compra) e
-- previsto pendente; limite vigente. Indicador: <80% ok, 80–100% atenção, >100% excedido.
create function public.category_month_status(p_environment public.environment, p_month date)
returns table (
  category_id uuid,
  name text,
  color text,
  archived boolean,
  budget bigint,
  spent bigint,
  planned bigint,
  level text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select date_trunc('month', p_month)::date as m_start,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m_end
  ),
  spent as (
    select coalesce(c.parent_id, c.id) as top, sum(e.amount) as total
    from public.expense_entries e
    join public.categories c on c.id = e.category_id, bounds b
    where e.environment = p_environment and e.entry_date between b.m_start and b.m_end
    group by 1
  ),
  planned as (
    select coalesce(c.parent_id, c.id) as top, sum(t.planned_amount) as total
    from public.transactions t
    join public.categories c on c.id = t.category_id, bounds b
    where t.environment = p_environment and t.status = 'previsto' and t.deleted_at is null
      and t.kind = 'despesa' and t.planned_date between b.m_start and b.m_end
    group by 1
  ),
  cat_rows as (
    select c.id, c.name, c.color, c.archived_at is not null as archived,
           public.budget_for(c.id, (select m_start from bounds)) as budget,
           coalesce(s.total, 0)::bigint as spent,
           coalesce(p.total, 0)::bigint as planned
    from public.categories c
    left join spent s on s.top = c.id
    left join planned p on p.top = c.id
    where c.environment = p_environment and c.parent_id is null
  )
  select r.id, r.name, r.color, r.archived, r.budget, r.spent, r.planned,
         case
           when r.budget is null then 'sem_limite'
           when r.spent * 100 < r.budget * 80 then 'ok'
           when r.spent <= r.budget then 'atencao'
           else 'excedido'
         end
  from cat_rows r
  where not r.archived or r.spent > 0 or r.planned > 0
  order by r.spent desc, r.name
$$;
revoke execute on function public.category_month_status(public.environment, date) from public, anon;
grant execute on function public.category_month_status(public.environment, date) to authenticated;
