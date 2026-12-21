-- Cartões de crédito, compras parceladas, faturas e pagamento integral.
--
-- Regras (DECISIONS.md D1–D4, P7–P9, P15–P16):
-- * vários cartões por ambiente; compra pertence ao ambiente do cartão;
-- * compra não afeta caixa; categoria conta no mês da compra (valor integral);
-- * fatura da 1ª parcela definida pela data da compra: data >= fechamento → fatura seguinte;
-- * parcelas em faturas mensais consecutivas, centavos distribuídos nas primeiras;
-- * faturas materializadas: datas fixadas na criação;
-- * um pagamento ativo por fatura (valor efetivamente pago), debitado de conta do mesmo ambiente;
--   pagamento não é despesa categorizada.

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  name text not null check (length(btrim(name)) between 1 and 60),
  bank text not null check (length(btrim(bank)) between 1 and 60),
  color text not null default '#820ad1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  closing_day smallint not null check (closing_day between 1 and 31),
  due_day smallint not null check (due_day between 1 and 31),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id, environment)
);
create unique index cards_unique_name on public.cards (owner_id, environment, lower(btrim(name)));

create table public.card_invoices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  card_id uuid not null,
  environment public.environment not null,
  reference_month date not null check (extract(day from reference_month) = 1),
  closing_date date not null,
  due_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (card_id, reference_month),
  unique (id, owner_id, environment),
  foreign key (card_id, owner_id, environment) references public.cards (id, owner_id, environment),
  check (due_date > closing_date),
  check (date_trunc('month', closing_date)::date = reference_month)
);

create table public.card_purchases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  card_id uuid not null,
  category_id uuid not null,
  description text not null check (length(btrim(description)) between 1 and 140),
  purchase_date date not null,
  amount bigint not null check (amount > 0),
  installments smallint not null default 1 check (installments between 1 and 48),
  first_invoice_month date not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (card_id, owner_id, environment) references public.cards (id, owner_id, environment),
  foreign key (category_id, owner_id, environment)
    references public.categories (id, owner_id, environment),
  check (amount >= installments)
);
create index card_purchases_card_idx on public.card_purchases (card_id) where deleted_at is null;
create index card_purchases_owner_env_date_idx
  on public.card_purchases (owner_id, environment, purchase_date) where deleted_at is null;

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  invoice_id uuid not null,
  account_id uuid not null,
  amount bigint not null check (amount > 0),
  payment_date date not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (invoice_id, owner_id, environment)
    references public.card_invoices (id, owner_id, environment),
  foreign key (account_id, owner_id, environment)
    references public.accounts (id, owner_id, environment)
);
-- Pagamento repetido não duplica débito: no máximo um pagamento ativo por fatura.
create unique index invoice_payments_one_active
  on public.invoice_payments (invoice_id) where deleted_at is null;
create index invoice_payments_account_idx on public.invoice_payments (account_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Cálculo de ciclos
-- ---------------------------------------------------------------------------

-- Dia do mês limitado ao último dia (ex.: 31 em fevereiro → 28/29).
create function public.clamp_day(p_month date, p_day int)
returns date
language sql
immutable
set search_path = ''
as $$
  select make_date(
    extract(year from p_month)::int,
    extract(month from p_month)::int,
    least(p_day, extract(day from (date_trunc('month', p_month) + interval '1 month - 1 day'))::int)
  )
$$;

-- Fechamento no mês de referência; vencimento é a primeira data com o dia de vencimento
-- estritamente após o fechamento.
create function public.invoice_dates(p_reference_month date, p_closing_day int, p_due_day int,
                                     out closing_date date, out due_date date)
language plpgsql
immutable
set search_path = ''
as $$
begin
  closing_date := public.clamp_day(p_reference_month, p_closing_day);
  due_date := public.clamp_day(p_reference_month, p_due_day);
  if due_date <= closing_date then
    due_date := public.clamp_day((p_reference_month + interval '1 month')::date, p_due_day);
  end if;
end
$$;

-- Obtém ou cria a fatura de um cartão num mês de referência. Executa como definer para
-- materializar faturas sem conceder escrita direta, mas só para cartões da própria usuária.
create function public.ensure_invoice(p_card_id uuid, p_reference_month date)
returns public.card_invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  card public.cards;
  inv public.card_invoices;
  dates record;
begin
  select * into card from public.cards c where c.id = p_card_id and c.owner_id = auth.uid();
  if not found then
    raise exception 'Cartão não encontrado' using errcode = 'P0002';
  end if;
  select * into inv from public.card_invoices i
    where i.card_id = p_card_id and i.reference_month = p_reference_month;
  if found then
    return inv;
  end if;
  select * into dates from public.invoice_dates(p_reference_month, card.closing_day, card.due_day);
  insert into public.card_invoices (owner_id, card_id, environment, reference_month, closing_date, due_date)
    values (card.owner_id, card.id, card.environment, p_reference_month, dates.closing_date, dates.due_date)
    on conflict (card_id, reference_month) do nothing;
  select * into inv from public.card_invoices i
    where i.card_id = p_card_id and i.reference_month = p_reference_month;
  return inv;
end
$$;

-- Mês de referência da fatura em que cai uma compra (pela data; no fechamento → seguinte).
create function public.invoice_month_for(p_card_id uuid, p_date date)
returns date
language plpgsql
set search_path = ''
as $$
declare
  month date := date_trunc('month', p_date)::date;
  inv public.card_invoices;
begin
  inv := public.ensure_invoice(p_card_id, month);
  if p_date >= inv.closing_date then
    month := (month + interval '1 month')::date;
  end if;
  return month;
end
$$;

revoke execute on function public.clamp_day(date, int) from public, anon;
revoke execute on function public.invoice_dates(date, int, int) from public, anon;
revoke execute on function public.ensure_invoice(uuid, date) from public, anon, authenticated;
revoke execute on function public.invoice_month_for(uuid, date) from public, anon;
grant execute on function public.clamp_day(date, int) to authenticated;
grant execute on function public.invoice_dates(date, int, int) to authenticated;
grant execute on function public.invoice_month_for(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Validações
-- ---------------------------------------------------------------------------
create function public.validate_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.environment <> old.environment then
    raise exception 'O ambiente do cartão não pode ser alterado' using errcode = 'P0001';
  end if;
  return new;
end
$$;

create function public.validate_card_purchase()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  card record;
  cat record;
  i int;
begin
  if tg_op = 'UPDATE' and new.deleted_at is not null then
    return new;
  end if;

  select c.environment, c.archived_at, c.name into card from public.cards c where c.id = new.card_id;
  if not found then
    raise exception 'Cartão não encontrado' using errcode = 'P0002';
  end if;
  new.environment := card.environment;

  if (tg_op = 'INSERT' or new.card_id <> old.card_id) and card.archived_at is not null then
    raise exception 'O cartão "%" está arquivado', card.name using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' or new.category_id <> old.category_id then
    select c.archived_at, p.archived_at as parent_archived_at into cat
    from public.categories c left join public.categories p on p.id = c.parent_id
    where c.id = new.category_id;
    if cat.archived_at is not null or cat.parent_archived_at is not null then
      raise exception 'Categoria arquivada não aceita novos lançamentos' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'INSERT' or new.purchase_date <> old.purchase_date or new.card_id <> old.card_id then
    perform public.assert_not_future(new.purchase_date);
    new.first_invoice_month := public.invoice_month_for(new.card_id, new.purchase_date);
  end if;

  -- Garante as faturas de todas as parcelas.
  for i in 0 .. new.installments - 1 loop
    perform public.ensure_invoice(new.card_id, (new.first_invoice_month + make_interval(months => i))::date);
  end loop;
  return new;
end
$$;

create function public.validate_invoice_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.invoice_id <> old.invoice_id then
      raise exception 'A fatura do pagamento não pode ser alterada' using errcode = 'P0001';
    end if;
    if new.deleted_at is not null then
      return new;
    end if;
  end if;
  select i.environment into new.environment from public.card_invoices i where i.id = new.invoice_id;
  if new.environment is null then
    raise exception 'Fatura não encontrada' using errcode = 'P0002';
  end if;
  perform public.assert_not_future(new.payment_date);
  perform public.assert_account_accepts_movement(new.account_id, new.payment_date,
    tg_op = 'INSERT' or new.account_id <> old.account_id);
  return new;
end
$$;

revoke execute on function public.validate_card() from public, anon, authenticated;
revoke execute on function public.validate_card_purchase() from public, anon, authenticated;
revoke execute on function public.validate_invoice_payment() from public, anon, authenticated;

-- A função ensure_invoice é chamada pelos triggers no contexto da usuária.
grant execute on function public.ensure_invoice(uuid, date) to authenticated;

create trigger a_guard_deleted before update on public.card_purchases
  for each row execute function public.guard_deleted();
create trigger a_guard_deleted before update on public.invoice_payments
  for each row execute function public.guard_deleted();
create trigger b_validate before insert or update on public.cards
  for each row execute function public.validate_card();
create trigger b_validate before insert or update on public.card_purchases
  for each row execute function public.validate_card_purchase();
create trigger b_validate before insert or update on public.invoice_payments
  for each row execute function public.validate_invoice_payment();

do $$
declare
  t text;
begin
  foreach t in array array['cards', 'card_invoices', 'card_purchases', 'invoice_payments'] loop
    execute format('create trigger c_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
    execute format('create trigger z_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                    using (owner_id = (select auth.uid()))', t || '_select_own', t);
    if t <> 'card_invoices' then
      execute format('create policy %I on public.%I for insert to authenticated
                      with check (owner_id = (select auth.uid()))', t || '_insert_own', t);
      execute format('create policy %I on public.%I for update to authenticated
                      using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))',
                     t || '_update_own', t);
    end if;
  end loop;
end
$$;

grant insert (id, environment, name, bank, color, closing_day, due_day) on public.cards to authenticated;
grant update (name, bank, color, closing_day, due_day, archived_at) on public.cards to authenticated;

grant insert (id, card_id, category_id, description, purchase_date, amount, installments)
  on public.card_purchases to authenticated;
grant update (card_id, category_id, description, purchase_date, amount, installments, deleted_at)
  on public.card_purchases to authenticated;

grant insert (id, invoice_id, account_id, amount, payment_date) on public.invoice_payments to authenticated;
grant update (account_id, amount, payment_date, deleted_at) on public.invoice_payments to authenticated;

-- ---------------------------------------------------------------------------
-- Parcelas (derivadas) e resumo de faturas
-- ---------------------------------------------------------------------------
create view public.card_installments
with (security_invoker = true)
as
  select p.owner_id, p.environment, p.card_id, p.id as purchase_id, i.id as invoice_id,
         n.number::smallint as number, p.installments,
         (p.amount / p.installments + case when n.number <= p.amount % p.installments then 1 else 0 end)::bigint
           as amount,
         p.description, p.category_id, p.purchase_date, p.amount as purchase_amount,
         i.reference_month
  from public.card_purchases p
  cross join lateral generate_series(1, p.installments) as n(number)
  join public.card_invoices i
    on i.card_id = p.card_id
   and i.reference_month = (p.first_invoice_month + make_interval(months => n.number - 1))::date
  where p.deleted_at is null;

revoke all on public.card_installments from anon, authenticated;
grant select on public.card_installments to authenticated;

create view public.invoice_summaries
with (security_invoker = true)
as
  select i.id as invoice_id, i.owner_id, i.environment, i.card_id, i.reference_month,
         i.closing_date, i.due_date,
         coalesce(t.total, 0)::bigint as total_amount,
         coalesce(t.items, 0)::int as items,
         pay.id as payment_id, pay.amount as paid_amount, pay.payment_date, pay.account_id as payment_account_id,
         case
           when pay.id is not null then 'paga'
           when public.today_sp() < i.closing_date then 'aberta'
           when public.today_sp() > i.due_date then 'vencida'
           else 'fechada'
         end as status
  from public.card_invoices i
  left join lateral (
    select sum(ci.amount) as total, count(*) as items
    from public.card_installments ci where ci.invoice_id = i.id
  ) t on true
  left join public.invoice_payments pay on pay.invoice_id = i.id and pay.deleted_at is null;

revoke all on public.invoice_summaries from anon, authenticated;
grant select on public.invoice_summaries to authenticated;

-- ---------------------------------------------------------------------------
-- Livro-razão: inclui pagamentos de fatura (saída de caixa, não é despesa categorizada).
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
  where ip.deleted_at is null;

-- Abertura da conta não pode passar por cima de pagamentos de fatura.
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
    if new.opening_date > old.opening_date and exists (
      select 1 from public.ledger_entries l
      where l.account_id = new.id and l.source <> 'saldo_inicial' and l.entry_date < new.opening_date
    ) then
      raise exception 'Há movimentos anteriores à nova data de abertura' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Despesas por competência (categorias/limites): despesas de conta pela data e compras no
-- cartão pela data da compra, com valor integral.
-- ---------------------------------------------------------------------------
create view public.expense_entries
with (security_invoker = true)
as
  select t.owner_id, t.environment, t.actual_date as entry_date, 'despesa'::text as source,
         t.id as source_id, t.actual_amount as amount, t.description, t.category_id,
         t.payment_method, t.account_id, null::uuid as card_id, 1::smallint as installments
  from public.transactions t
  where t.deleted_at is null and t.status = 'realizado' and t.kind = 'despesa'
  union all
  select p.owner_id, p.environment, p.purchase_date, 'compra_cartao', p.id, p.amount, p.description,
         p.category_id, 'credito'::public.payment_method, null, p.card_id, p.installments
  from public.card_purchases p
  where p.deleted_at is null;

revoke all on public.expense_entries from anon, authenticated;
grant select on public.expense_entries to authenticated;
