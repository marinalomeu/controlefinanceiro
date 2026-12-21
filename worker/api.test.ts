/* eslint-disable @typescript-eslint/no-explicit-any -- respostas JSON lidas nos testes */
// Integração da API do Worker com um Postgres real (banco descartável, dados fictícios).
// Requer variáveis PG* (PGHOST, PGUSER, PGPASSWORD); roda em `npm run test:worker`.
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import worker, { type Env } from './index';
import { hashPassword, verifyPassword } from './security';

const DB = 'cf_worker_test';
const base = `postgresql://${process.env.PGUSER}:${process.env.PGPASSWORD}@${process.env.PGHOST ?? 'localhost'}:${process.env.PGPORT ?? 5432}`;
const env: Env = {
  DATABASE_URL: `${base}/${DB}`,
  BOOTSTRAP_SECRET: 'codigo-de-configuracao-ficticio',
  ASSETS: { fetch: async () => new Response('app') },
};
const ORIGIN = 'https://financas.exemplo.test';

async function admin(sql: string, database = 'postgres') {
  const client = new pg.Client({ connectionString: `${base}/${database}` });
  await client.connect();
  try {
    return (await client.query(sql)).rows;
  } finally {
    await client.end();
  }
}

function api(path: string, init: { body?: unknown; cookie?: string; headers?: HeadersInit } = {}) {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (init.cookie) headers.set('Cookie', init.cookie);
  return worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
    env,
  );
}

const cookieOf = (response: Response) =>
  (response.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';

async function op(name: string, cookie: string, input: unknown = {}) {
  const response = await api(`/api/op/${name}`, { body: input, cookie });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

let marina = '';
let intrusa = '';
const SENHA = 'senha-ficticia-longa-1';

beforeAll(async () => {
  await admin(`drop database if exists ${DB} with (force)`);
  await admin(`create database ${DB}`);
  execFileSync('bash', ['scripts/db-migrate.sh'], {
    env: { ...process.env, DATABASE_URL: env.DATABASE_URL },
    stdio: 'ignore',
  });
}, 60_000);

afterAll(async () => {
  await admin(`drop database if exists ${DB} with (force)`);
});

describe('senhas', () => {
  it('guarda só o hash e confere a senha', async () => {
    const hash = await hashPassword('uma-senha-qualquer');
    expect(hash).not.toContain('uma-senha-qualquer');
    expect(await verifyPassword('uma-senha-qualquer', hash)).toBe(true);
    expect(await verifyPassword('outra-senha', hash)).toBe(false);
    expect(await verifyPassword('x', 'formato-invalido')).toBe(false);
  });
});

describe('primeiro acesso e login', () => {
  it('fica disponível só enquanto não há usuária', async () => {
    expect(await (await api('/api/auth/setup')).json()).toEqual({ available: true });
  });

  it('exige o código de configuração e senha forte', async () => {
    const wrong = await api('/api/auth/setup', {
      body: { secret: 'errado', email: 'marina@exemplo.test', password: SENHA },
    });
    expect(wrong.status).toBe(401);
    const weak = await api('/api/auth/setup', {
      body: { secret: env.BOOTSTRAP_SECRET, email: 'marina@exemplo.test', password: 'curta' },
    });
    expect(weak.status).toBe(400);
  });

  it('cria a usuária, entra e depois se desliga', async () => {
    const response = await api('/api/auth/setup', {
      body: { secret: env.BOOTSTRAP_SECRET, email: 'Marina@Exemplo.test', password: SENHA },
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.get('Set-Cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    marina = cookieOf(response);

    const again = await api('/api/auth/setup', {
      body: { secret: env.BOOTSTRAP_SECRET, email: 'outra@exemplo.test', password: SENHA },
    });
    expect(again.status).toBe(409);
    expect(await (await api('/api/auth/setup')).json()).toEqual({ available: false });

    const stored = await admin('select password_hash from auth.users', DB);
    expect(stored[0].password_hash).toMatch(/^pbkdf2-sha256\$/);
  });

  it('login com senha errada é genérico; com a certa abre sessão', async () => {
    const bad = await api('/api/auth/login', {
      body: { email: 'marina@exemplo.test', password: 'errada' },
    });
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: { message: 'E-mail ou senha inválidos.' } });
    const unknown = await api('/api/auth/login', {
      body: { email: 'ninguem@exemplo.test', password: 'errada' },
    });
    expect(await unknown.json()).toEqual({ error: { message: 'E-mail ou senha inválidos.' } });

    const good = await api('/api/auth/login', {
      body: { email: 'MARINA@exemplo.test', password: SENHA },
    });
    expect(good.status).toBe(200);
    const me = await api('/api/auth/me', { cookie: cookieOf(good) });
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe(
      'marina@exemplo.test',
    );
  });

  it('bloqueia após 5 tentativas erradas para o mesmo e-mail', async () => {
    await admin('delete from auth.login_attempts', DB);
    for (let i = 0; i < 5; i++) {
      await api('/api/auth/login', { body: { email: 'marina@exemplo.test', password: 'x' } });
    }
    const blocked = await api('/api/auth/login', {
      body: { email: 'marina@exemplo.test', password: SENHA },
    });
    expect(blocked.status).toBe(429);
    await admin('delete from auth.login_attempts', DB);
  });

  it('sair encerra a sessão no servidor', async () => {
    const login = await api('/api/auth/login', {
      body: { email: 'marina@exemplo.test', password: SENHA },
    });
    const cookie = cookieOf(login);
    await api('/api/auth/logout', { body: {}, cookie });
    expect((await api('/api/auth/me', { cookie })).status).toBe(401);
    expect((await op('listAccounts', cookie)).status).toBe(401);
  });
});

describe('operações de dados', () => {
  const contaId = '00000000-0000-4000-8000-00000000c001';

  beforeAll(async () => {
    // Segunda usuária criada direto no banco (o primeiro acesso só cria uma).
    await admin(
      `insert into auth.users (email, password_hash)
       values ('intrusa@exemplo.test', '${await hashPassword(SENHA)}')`,
      DB,
    );
    const login = await api('/api/auth/login', {
      body: { email: 'intrusa@exemplo.test', password: SENHA },
    });
    intrusa = cookieOf(login);
  });

  it('sem sessão não acessa nada', async () => {
    const { status, body } = await op('listAccounts', '');
    expect(status).toBe(401);
    expect(body.error.code).toBe('SESSAO');
  });

  it('cria conta e devolve saldos em centavos como número', async () => {
    const created = await op('createAccount', marina, {
      environment: 'PF',
      bank: 'Banco Fictício',
      name: 'Corrente',
      color: '#2563eb',
      opening_balance: 123456,
      opening_date: '2026-01-01',
    });
    expect(created.status).toBe(200);
    const { body } = await op('listAccounts', marina);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      total_balance: 123456,
      available_balance: 123456,
      opening_date: '2026-01-01',
    });
  });

  it('inserção com id do cliente é idempotente (reenvio não duplica)', async () => {
    const [account] = (await op('listAccounts', marina)).body.data;
    const input = {
      id: contaId,
      account_id: account.id,
      kind: 'receita',
      category_id: null,
      description: 'Venda fictícia',
      payment_method: 'pix',
      actual_amount: 1000,
      actual_date: '2026-02-01',
    };
    const first = await op('createRealizedTransaction', marina, input);
    expect(first.body).toEqual({ data: null });
    expect((await op('createRealizedTransaction', marina, input)).status).toBe(200);
    const { body } = await op('listAccounts', marina);
    expect(body.data[0].total_balance).toBe(124456);
  });

  it('regra de negócio do banco chega em português', async () => {
    const [account] = (await op('listAccounts', marina)).body.data;
    const { status, body } = await op('createRealizedTransaction', marina, {
      id: '00000000-0000-4000-8000-00000000c002',
      account_id: account.id,
      kind: 'receita',
      category_id: null,
      description: 'Futuro',
      payment_method: 'pix',
      actual_amount: 1000,
      actual_date: '2999-01-01',
    });
    expect(status).toBe(400);
    expect(body.error.code).toBe('P0001');
    expect(body.error.message).toMatch(/futur/i);
  });

  it('outra usuária não vê nem altera os dados', async () => {
    expect((await op('listAccounts', intrusa)).body.data).toEqual([]);
    expect((await op('getTransaction', intrusa, { id: contaId })).status).toBe(404);
    await op('deleteTransaction', intrusa, { id: contaId });
    const { body } = await op('getTransaction', marina, { id: contaId });
    expect(body.data.deleted_at).toBeNull();
  });

  it('recusa campos fora da lista e operações desconhecidas', async () => {
    const extra = await op('updateAccount', marina, {
      id: contaId,
      patch: { owner_id: '00000000-0000-4000-8000-000000000000' },
    });
    expect(extra.status).toBe(400);
    expect((await op('toString', marina)).status).toBe(404);
    expect((await op('constructor', marina)).status).toBe(404);
  });

  it('recusa escrita vinda de outro site ou sem JSON', async () => {
    const crossSite = await api('/api/op/listAccounts', {
      body: {},
      cookie: marina,
      headers: { Origin: 'https://site-malicioso.test' },
    });
    expect(crossSite.status).toBe(403);
    const form = await api('/api/op/listAccounts', {
      body: {},
      cookie: marina,
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(form.status).toBe(403);
  });

  it('respostas da API não são guardadas em cache', async () => {
    const response = await api('/api/auth/me', { cookie: marina });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('fora de /api serve o app', async () => {
    expect(await (await api('/pf')).text()).toBe('app');
  });
});
