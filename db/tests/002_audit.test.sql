-- Trilha de auditoria: gravada por trigger, isolada por dona, imutável pelo cliente.
begin;

select tests.create_user('00000000-0000-0000-0000-00000000000a', 'a@exemplo.test');
select tests.create_user('00000000-0000-0000-0000-00000000000b', 'b@exemplo.test');

-- Tabela temporária de teste com o trigger de auditoria.
create table public.audit_probe (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  name text not null,
  updated_at timestamptz not null default now()
);
alter table public.audit_probe enable row level security;
create policy audit_probe_own on public.audit_probe for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
grant select, insert, update, delete on public.audit_probe to authenticated;
create trigger audit_probe_audit after insert or update or delete on public.audit_probe
  for each row execute function public.audit_row();

select tests.login_as('00000000-0000-0000-0000-00000000000a');
insert into public.audit_probe (id, name) values ('10000000-0000-0000-0000-000000000001', 'original');
update public.audit_probe set name = 'alterado' where id = '10000000-0000-0000-0000-000000000001';
update public.audit_probe set updated_at = now() where id = '10000000-0000-0000-0000-000000000001';
delete from public.audit_probe where id = '10000000-0000-0000-0000-000000000001';

select tests.assert(
  (select array_agg(action order by created_at, action desc) from public.audit_events
    where entity_id = '10000000-0000-0000-0000-000000000001') = array['insert', 'update', 'delete'],
  'insert, update relevante e delete auditados (update só de updated_at ignorado)'
);
select tests.assert(
  (select before ->> 'name' = 'original' and after ->> 'name' = 'alterado'
     and actor_id = '00000000-0000-0000-0000-00000000000a'
   from public.audit_events
   where entity_id = '10000000-0000-0000-0000-000000000001' and action = 'update'),
  'update registra before/after e autora'
);

-- Cliente não escreve nem altera auditoria.
select tests.assert_fails(
  $$insert into public.audit_events (owner_id, entity, entity_id, action)
    values ('00000000-0000-0000-0000-00000000000a', 'x', gen_random_uuid(), 'insert')$$,
  'authenticated não insere auditoria', '42501');
select tests.assert_fails(
  $$update public.audit_events set entity = 'x'$$, 'authenticated não altera auditoria', '42501');
select tests.assert_fails(
  $$delete from public.audit_events$$, 'authenticated não apaga auditoria', '42501');

-- Outra usuária não enxerga a auditoria da primeira.
select tests.login_as('00000000-0000-0000-0000-00000000000b');
select tests.assert((select count(*) from public.audit_events) = 0, 'B não vê auditoria de A');

-- Anônimo não lê auditoria.
select tests.login_anon();
select tests.assert_fails($$select 1 from public.audit_events$$, 'anon não lê auditoria', '42501');

rollback;
