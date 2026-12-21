-- Garantias globais: RLS em todas as tabelas, nada exposto a anon.
begin;

-- Toda tabela do schema public tem RLS habilitado.
select tests.assert(
  not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  ),
  'todas as tabelas de public devem ter RLS habilitado'
);

-- Toda tabela do schema public tem ao menos uma política.
select tests.assert(
  not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
  ),
  'todas as tabelas de public devem ter políticas'
);

-- Toda tabela de dados tem owner_id obrigatório.
select tests.assert(
  not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (
        select 1 from pg_attribute a
        where a.attrelid = c.oid and a.attname = 'owner_id' and a.attnotnull and not a.attisdropped
      )
  ),
  'todas as tabelas de public devem ter owner_id not null'
);

-- anon não tem privilégio algum em tabelas de public.
select tests.assert(
  not exists (
    select 1 from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'
  ),
  'anon não deve ter privilégios em tabelas'
);

-- anon não executa nenhuma função de public.
select tests.assert(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
  ),
  'anon não deve executar funções de public'
);

-- Funções security definer fixam search_path.
select tests.assert(
  not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(p.proconfig) cfg where cfg like 'search_path=%')
  ),
  'funções security definer devem fixar search_path'
);

rollback;
