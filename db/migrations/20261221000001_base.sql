-- Fundação: tipos comuns, utilitários, privilégios padrão e auditoria.
-- Toda tabela de dados terá owner_id, RLS habilitado e políticas por auth.uid().

-- Privilégios padrão: nada é acessível a anon; funções não são executáveis por padrão.
-- Cada tabela/função concede explicitamente o que precisa a authenticated.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- O EXECUTE para PUBLIC é um padrão global do Postgres: só é removido sem "in schema".
alter default privileges revoke execute on functions from public;

create type public.environment as enum ('PF', 'PJ');

-- Data civil atual no fuso da usuária.
create function public.today_sp()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
revoke execute on function public.today_sp() from public, anon;
grant execute on function public.today_sp() to authenticated;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- Trilha de auditoria: somente leitura para a dona; escrita exclusiva via trigger.
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  actor_id uuid,
  entity text not null,
  entity_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  before jsonb,
  after jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index audit_events_owner_entity_idx
  on public.audit_events (owner_id, entity, entity_id, created_at);

alter table public.audit_events enable row level security;
revoke all on public.audit_events from anon, authenticated;
grant select on public.audit_events to authenticated;
create policy audit_events_select_own on public.audit_events
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Trigger genérico de auditoria (tabelas com colunas id e owner_id).
create function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  cur jsonb := coalesce(new_row, old_row);
begin
  if tg_op = 'UPDATE' and old_row - 'updated_at' = new_row - 'updated_at' then
    return new;
  end if;
  insert into public.audit_events (owner_id, actor_id, entity, entity_id, action, before, after)
  values (
    (cur ->> 'owner_id')::uuid,
    auth.uid(),
    tg_table_name,
    (cur ->> 'id')::uuid,
    lower(tg_op),
    old_row,
    new_row
  );
  return coalesce(new, old);
end
$$;
revoke execute on function public.audit_row() from public, anon, authenticated;
