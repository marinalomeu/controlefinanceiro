-- Núcleo financeiro: contas, categorias, receitas/despesas, transferências, ajustes,
-- livro-razão canônico e saldos.
--
-- Princípios:
-- * valores em centavos (bigint), sempre positivos nos movimentos (o sinal vem do tipo);
-- * vínculos compostos (id, owner_id, environment) impedem cruzar donas ou ambientes;
-- * exclusão lógica (deleted_at); registro excluído é imutável;
-- * saldo é sempre derivado do livro-razão, nunca armazenado.

create type public.transaction_kind as enum ('receita', 'despesa');
create type public.transaction_status as enum ('previsto', 'realizado', 'cancelado');
create type public.payment_method as enum ('pix', 'debito', 'credito', 'outros');
create type public.invoice_tax_status as enum ('nao_aplica', 'pendente', 'emitida');

-- ---------------------------------------------------------------------------
-- Contas
-- ---------------------------------------------------------------------------
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  bank text not null check (length(btrim(bank)) between 1 and 60),
  name text not null check (length(btrim(name)) between 1 and 60),
  color text not null default '#5b4bc4' check (color ~ '^#[0-9a-fA-F]{6}$'),
  opening_balance bigint not null default 0,
  opening_date date not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id, environment),
  unique (id, owner_id)
);
create unique index accounts_unique_name
  on public.accounts (owner_id, environment, lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- Categorias (de despesa), um nível de subcategoria
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  parent_id uuid,
  name text not null check (length(btrim(name)) between 1 and 60),
  color text not null default '#8a7fd6' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id, environment),
  foreign key (parent_id, owner_id, environment)
    references public.categories (id, owner_id, environment),
  check (parent_id is null or parent_id <> id)
);
create unique index categories_unique_name
  on public.categories (owner_id, environment, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- Receitas e despesas
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  account_id uuid not null,
  kind public.transaction_kind not null,
  category_id uuid,
  description text not null check (length(btrim(description)) between 1 and 140),
  payment_method public.payment_method,
  status public.transaction_status not null default 'realizado',
  planned_amount bigint check (planned_amount > 0),
  planned_date date,
  actual_amount bigint check (actual_amount > 0),
  actual_date date,
  invoice_tax_status public.invoice_tax_status,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, owner_id, environment)
    references public.accounts (id, owner_id, environment),
  foreign key (category_id, owner_id, environment)
    references public.categories (id, owner_id, environment),
  -- Despesa exige categoria e forma de pagamento; crédito é registrado como compra no cartão.
  check (kind = 'receita' or (category_id is not null and payment_method is not null)),
  check (kind = 'despesa' or category_id is null),
  check (payment_method is distinct from 'credito'),
  -- Nota fiscal só existe em receita PJ.
  check ((kind = 'receita' and environment = 'PJ') = (invoice_tax_status is not null)),
  check (status <> 'realizado' or (actual_amount is not null and actual_date is not null)),
  check (status <> 'previsto' or (planned_amount is not null and planned_date is not null)),
  check (planned_amount is not null or actual_amount is not null)
);
create index transactions_owner_env_date_idx
  on public.transactions (owner_id, environment, coalesce(actual_date, planned_date))
  where deleted_at is null;
create index transactions_account_idx on public.transactions (account_id) where deleted_at is null;
create index transactions_category_idx on public.transactions (category_id) where deleted_at is null;
create index transactions_status_idx on public.transactions (owner_id, status) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Transferências próprias (uma linha = débito e crédito atômicos)
-- ---------------------------------------------------------------------------
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_account_id uuid not null,
  destination_account_id uuid not null,
  amount bigint not null check (amount > 0),
  transfer_date date not null,
  description text check (description is null or length(description) <= 140),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (source_account_id, owner_id) references public.accounts (id, owner_id),
  foreign key (destination_account_id, owner_id) references public.accounts (id, owner_id),
  check (source_account_id <> destination_account_id)
);
create index transfers_source_idx on public.transfers (source_account_id) where deleted_at is null;
create index transfers_destination_idx on public.transfers (destination_account_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Ajustes de saldo (correções auditáveis, com motivo)
-- ---------------------------------------------------------------------------
create table public.balance_adjustments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  amount bigint not null check (amount <> 0),
  adjustment_date date not null,
  reason text not null check (length(btrim(reason)) between 3 and 200),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, owner_id) references public.accounts (id, owner_id)
);
create index balance_adjustments_account_idx
  on public.balance_adjustments (account_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Validações (triggers before)
-- ---------------------------------------------------------------------------

-- Movimento realizado precisa de conta ativa, data não futura e não anterior à abertura da conta.
create function public.assert_account_accepts_movement(p_account_id uuid, p_date date, p_check_archived boolean)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  acc record;
begin
  select a.opening_date, a.archived_at, a.name into acc from public.accounts a where a.id = p_account_id;
  if not found then
    raise exception 'Conta não encontrada' using errcode = 'P0002';
  end if;
  if p_check_archived and acc.archived_at is not null then
    raise exception 'A conta "%" está arquivada', acc.name using errcode = 'P0001';
  end if;
  if p_date is not null and p_date < acc.opening_date then
    raise exception 'Data anterior à abertura da conta "%"', acc.name using errcode = 'P0001';
  end if;
end
$$;

create function public.assert_not_future(p_date date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_date > public.today_sp() then
    raise exception 'Movimento realizado não pode ter data futura' using errcode = 'P0001';
  end if;
end
$$;

-- Registro excluído é imutável. Ao excluir, nenhum outro campo muda e a data é a do servidor.
create function public.guard_deleted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.deleted_at is not null then
    raise exception 'Registro excluído não pode ser alterado' using errcode = 'P0001';
  end if;
  if new.deleted_at is not null then
    new := old;
    new.deleted_at := now();
  end if;
  return new;
end
$$;

create function public.validate_account()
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
      exists (select 1 from public.transactions t where t.account_id = new.id and t.deleted_at is null
              and t.status = 'realizado' and t.actual_date < new.opening_date)
      or exists (select 1 from public.transfers t where new.id in (t.source_account_id, t.destination_account_id)
                 and t.deleted_at is null and t.transfer_date < new.opening_date)
      or exists (select 1 from public.balance_adjustments b where b.account_id = new.id
                 and b.deleted_at is null and b.adjustment_date < new.opening_date)
    ) then
      raise exception 'Há movimentos anteriores à nova data de abertura' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

create function public.validate_category()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent record;
begin
  if tg_op = 'UPDATE' and (new.environment <> old.environment or new.parent_id is distinct from old.parent_id) then
    raise exception 'Ambiente e categoria-mãe não podem ser alterados' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and new.parent_id is not null then
    select c.parent_id, c.archived_at into parent from public.categories c where c.id = new.parent_id;
    if parent.parent_id is not null then
      raise exception 'Subcategoria não pode ter subcategorias' using errcode = 'P0001';
    end if;
    if parent.archived_at is not null then
      raise exception 'Categoria-mãe arquivada' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

create function public.validate_transaction()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cat record;
  relevant_change boolean;
begin
  -- Ambiente sempre derivado da conta.
  select a.environment into new.environment from public.accounts a where a.id = new.account_id;

  if tg_op = 'UPDATE' then
    if new.kind <> old.kind then
      raise exception 'O tipo do lançamento não pode ser alterado' using errcode = 'P0001';
    end if;
    -- Exclusão lógica: nada mais pode mudar junto.
    if new.deleted_at is not null then
      return new;
    end if;
  end if;

  if new.kind = 'receita' and new.environment = 'PJ' then
    new.invoice_tax_status := coalesce(new.invoice_tax_status, 'pendente');
  elsif tg_op = 'UPDATE' and new.environment <> old.environment then
    new.invoice_tax_status := null;
  end if;

  relevant_change := tg_op = 'INSERT'
    or new.account_id <> old.account_id
    or new.category_id is distinct from old.category_id
    or new.actual_date is distinct from old.actual_date
    or new.status <> old.status;

  if relevant_change and new.status = 'realizado' then
    perform public.assert_account_accepts_movement(
      new.account_id, new.actual_date, tg_op = 'INSERT' or new.account_id <> old.account_id);
    perform public.assert_not_future(new.actual_date);
  end if;

  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id) then
    select c.archived_at, p.archived_at as parent_archived_at into cat
    from public.categories c left join public.categories p on p.id = c.parent_id
    where c.id = new.category_id;
    if cat.archived_at is not null or cat.parent_archived_at is not null then
      raise exception 'Categoria arquivada não aceita novos lançamentos' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

create function public.validate_transfer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.deleted_at is not null then
    return new;
  end if;
  perform public.assert_not_future(new.transfer_date);
  perform public.assert_account_accepts_movement(new.source_account_id, new.transfer_date,
    tg_op = 'INSERT' or new.source_account_id <> old.source_account_id);
  perform public.assert_account_accepts_movement(new.destination_account_id, new.transfer_date,
    tg_op = 'INSERT' or new.destination_account_id <> old.destination_account_id);
  return new;
end
$$;

create function public.validate_adjustment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.deleted_at is null or row(new.account_id, new.amount, new.adjustment_date, new.reason)
       is distinct from row(old.account_id, old.amount, old.adjustment_date, old.reason) then
      raise exception 'Ajuste não pode ser editado; exclua e registre outro' using errcode = 'P0001';
    end if;
    return new;
  end if;
  perform public.assert_not_future(new.adjustment_date);
  perform public.assert_account_accepts_movement(new.account_id, new.adjustment_date, true);
  return new;
end
$$;

-- Asserções são chamadas pelos triggers no contexto da usuária (somente leitura, sujeitas a RLS).
revoke execute on function public.assert_account_accepts_movement(uuid, date, boolean) from public, anon;
revoke execute on function public.assert_not_future(date) from public, anon;
grant execute on function public.assert_account_accepts_movement(uuid, date, boolean) to authenticated;
grant execute on function public.assert_not_future(date) to authenticated;
revoke execute on function public.guard_deleted() from public, anon, authenticated;
revoke execute on function public.validate_account() from public, anon, authenticated;
revoke execute on function public.validate_category() from public, anon, authenticated;
revoke execute on function public.validate_transaction() from public, anon, authenticated;
revoke execute on function public.validate_transfer() from public, anon, authenticated;
revoke execute on function public.validate_adjustment() from public, anon, authenticated;

-- Triggers: guarda de exclusão → validação → updated_at (before); auditoria (after).
create trigger a_guard_deleted before update on public.transactions
  for each row execute function public.guard_deleted();
create trigger a_guard_deleted before update on public.transfers
  for each row execute function public.guard_deleted();
create trigger a_guard_deleted before update on public.balance_adjustments
  for each row execute function public.guard_deleted();

create trigger b_validate before insert or update on public.accounts
  for each row execute function public.validate_account();
create trigger b_validate before insert or update on public.categories
  for each row execute function public.validate_category();
create trigger b_validate before insert or update on public.transactions
  for each row execute function public.validate_transaction();
create trigger b_validate before insert or update on public.transfers
  for each row execute function public.validate_transfer();
create trigger b_validate before insert or update on public.balance_adjustments
  for each row execute function public.validate_adjustment();

do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'categories', 'transactions', 'transfers', 'balance_adjustments'] loop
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

-- Grants por coluna: o cliente nunca define owner_id, environment derivado, timestamps etc.
-- O id pode ser gerado no cliente: reenviar o mesmo lançamento falha por chave duplicada (idempotência).
grant insert (id, environment, bank, name, color, opening_balance, opening_date)
  on public.accounts to authenticated;
grant update (bank, name, color, opening_balance, opening_date, archived_at)
  on public.accounts to authenticated;

grant insert (id, environment, parent_id, name, color) on public.categories to authenticated;
grant update (name, color, archived_at) on public.categories to authenticated;

grant insert (id, account_id, kind, category_id, description, payment_method, status,
              planned_amount, planned_date, actual_amount, actual_date, invoice_tax_status)
  on public.transactions to authenticated;
grant update (account_id, category_id, description, payment_method,
              actual_amount, actual_date, invoice_tax_status, deleted_at)
  on public.transactions to authenticated;

grant insert (id, source_account_id, destination_account_id, amount, transfer_date, description)
  on public.transfers to authenticated;
grant update (source_account_id, destination_account_id, amount, transfer_date, description, deleted_at)
  on public.transfers to authenticated;

grant insert (id, account_id, amount, adjustment_date, reason) on public.balance_adjustments to authenticated;
grant update (deleted_at) on public.balance_adjustments to authenticated;

-- ---------------------------------------------------------------------------
-- Livro-razão canônico: única fonte para saldos. Valores com sinal.
-- security_invoker garante que o RLS das tabelas de origem se aplica.
-- ---------------------------------------------------------------------------
create view public.ledger_entries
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
  where b.deleted_at is null;

revoke all on public.ledger_entries from anon, authenticated;
grant select on public.ledger_entries to authenticated;

-- Saldos por conta. Reservas entram na etapa 5; até lá reservado = 0.
create view public.account_balances
with (security_invoker = true)
as
  select a.id as account_id, a.owner_id, a.environment,
         coalesce(sum(l.amount), 0)::bigint as total_balance,
         0::bigint as reserved_balance,
         coalesce(sum(l.amount), 0)::bigint as available_balance
  from public.accounts a
  left join public.ledger_entries l on l.account_id = a.id
  group by a.id, a.owner_id, a.environment;

revoke all on public.account_balances from anon, authenticated;
grant select on public.account_balances to authenticated;

-- Extrato de uma conta num período, com saldo acumulado (inclui tudo antes do período).
create function public.account_statement(p_account_id uuid, p_from date, p_to date)
returns table (
  entry_date date,
  source text,
  source_id uuid,
  description text,
  category_id uuid,
  payment_method public.payment_method,
  counterpart_account_id uuid,
  amount bigint,
  running_balance bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with ordered as (
    select l.*,
           sum(l.amount) over (
             order by l.entry_date, (l.source = 'saldo_inicial') desc, l.created_at, l.source_id
             rows between unbounded preceding and current row
           )::bigint as running_balance
    from public.ledger_entries l
    where l.account_id = p_account_id and l.entry_date <= p_to
  )
  select o.entry_date, o.source, o.source_id, o.description, o.category_id, o.payment_method,
         o.counterpart_account_id, o.amount, o.running_balance
  from ordered o
  where o.entry_date >= p_from
  order by o.entry_date, (o.source = 'saldo_inicial') desc, o.created_at, o.source_id
$$;

revoke execute on function public.account_statement(uuid, date, date) from public, anon;
grant execute on function public.account_statement(uuid, date, date) to authenticated;

-- Saldo de abertura do período (antes de p_from), para o cabeçalho do extrato.
create function public.account_balance_before(p_account_id uuid, p_date date)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(l.amount), 0)::bigint
  from public.ledger_entries l
  where l.account_id = p_account_id and l.entry_date < p_date
$$;

revoke execute on function public.account_balance_before(uuid, date) from public, anon;
grant execute on function public.account_balance_before(uuid, date) to authenticated;
