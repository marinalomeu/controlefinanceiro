-- Plataforma: papéis, identidade e login próprio (Neon + Cloudflare Worker).
--
-- O Worker conecta com o papel dono do banco e, para cada pedido de uma usuária logada, abre
-- uma transação com "role = authenticated" e "request.jwt.claim.sub = <id da usuária>".
-- Assim RLS, grants por coluna e triggers valem exatamente como antes. As tabelas de login
-- (senhas, sessões, tentativas) ficam no schema auth e NÃO são acessíveis a authenticated:
-- só o código de login do Worker, com o papel dono, as lê.

do $$ begin
  -- anon é mantido apenas porque as migrations revogam privilégios dele explicitamente.
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

-- O papel que aplica as migrations (o mesmo da conexão do Worker) precisa poder assumir
-- authenticated. Superusuário (testes locais) já pode; no Neon, o dono recebe a permissão.
do $$ begin
  if not (select rolsuper from pg_roles where rolname = current_user) then
    execute format('grant authenticated to %I', current_user);
  end if;
end $$;

create schema auth;
revoke all on schema auth from public;
grant usage on schema auth to authenticated;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);
create unique index users_email_key on auth.users (lower(email));
revoke all on auth.users from public, anon, authenticated;

-- Sessões opacas: o cookie guarda o token; o banco guarda só o hash SHA-256.
create table auth.sessions (
  token_hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_user_idx on auth.sessions (user_id);
revoke all on auth.sessions from public, anon, authenticated;

-- Limite de tentativas de login (hashes de e-mail e IP, nunca o valor em claro).
create table auth.login_attempts (
  id bigint generated always as identity primary key,
  email_hash text not null,
  ip_hash text not null,
  attempted_at timestamptz not null default now()
);
create index login_attempts_time_idx on auth.login_attempts (attempted_at);
revoke all on auth.login_attempts from public, anon, authenticated;

-- Identidade da usuária na transação corrente (definida pelo Worker; vazia = ninguém).
create function auth.uid()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
revoke execute on function auth.uid() from public;
grant execute on function auth.uid() to authenticated;

grant usage on schema public to authenticated;
