-- Revisão de segurança (etapa 7): regras globais que valem para qualquer tabela/view nova.
begin;

-- Toda view de public aplica o RLS de quem consulta (security_invoker).
select tests.assert(
  not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not coalesce('security_invoker=true' = any (c.reloptions), false)
  ),
  'todas as views de public devem ser security_invoker');

-- A usuária nunca grava owner_id: vem de auth.uid() por padrão.
select tests.assert(
  not exists (
    select 1 from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'authenticated' and column_name = 'owner_id'
      and privilege_type in ('INSERT', 'UPDATE')
  ),
  'owner_id não pode ser inserido/alterado pelo cliente');

-- Sem exclusão física nem truncate pelo cliente (exclusão é lógica e auditada). Exceção única:
-- vigências de limite (configuração, não movimento), excluídas por set_category_budget e auditadas.
select tests.assert(
  not exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and privilege_type in ('DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')
      and not (table_name = 'category_budgets' and privilege_type = 'DELETE')
  ),
  'authenticated não tem delete/truncate/references/trigger');

-- Escrita só por colunas explícitas: nenhum insert/update na tabela inteira.
select tests.assert(
  not exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'authenticated'
      and privilege_type in ('INSERT', 'UPDATE')
  ),
  'insert/update só por grants de coluna');

select tests.assert(
  exists (select 1 from pg_trigger t where t.tgrelid = 'public.category_budgets'::regclass
          and t.tgname = 'z_audit' and (t.tgtype & 8) <> 0),
  'exclusão de vigência de limite é auditada');

-- Auditoria é somente leitura para a usuária.
select tests.assert(
  not exists (
    select 1 from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'audit_events' and grantee = 'authenticated'
      and privilege_type <> 'SELECT'
  ),
  'audit_events é somente leitura');

-- Views e funções: anon não lê nenhuma view.
select tests.assert(
  not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v' and has_table_privilege('anon', c.oid, 'select')
  ),
  'anon não lê views');

-- Funções security definer são poucas e conhecidas (revisão manual ao adicionar outra).
select tests.assert(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef)
    = array['audit_row', 'ensure_invoice'],
  'lista de funções security definer revisada');

-- Funções de trigger não são executáveis diretamente pela usuária.
select tests.assert(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
      and has_function_privilege('authenticated', p.oid, 'execute')
  ),
  'funções de trigger não são chamáveis');

rollback;
