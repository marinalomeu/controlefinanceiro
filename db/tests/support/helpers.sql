-- Utilitários de teste.
create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.assert(condition boolean, message text) returns void
language plpgsql as $$
begin
  if condition is not true then
    raise exception 'ASSERT FALHOU: %', message;
  end if;
end $$;

-- Executa SQL e exige que falhe (opcionalmente com SQLSTATE específico).
create function tests.assert_fails(sql text, message text, expected_state text default null)
returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if expected_state is not null and sqlstate <> expected_state then
      raise exception 'ASSERT FALHOU: % (esperado %, obtido %: %)', message, expected_state, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'ASSERT FALHOU: % (comando não falhou)', message;
end $$;

-- Cria usuária de teste (dados fictícios).
create function tests.create_user(id uuid, email text) returns uuid
language sql as $$ insert into auth.users (id, email, password_hash) values (id, email, 'sem-senha-teste') returning id $$;

-- Assume a identidade de uma usuária autenticada na transação corrente.
create function tests.login_as(id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', id::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tests.login_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'anon', true);
end $$;

-- Para voltar ao superusuário dentro do teste use: reset role;

grant execute on all functions in schema tests to anon, authenticated;
