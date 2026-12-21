// Login próprio: senha com hash PBKDF2, sessão opaca em cookie HttpOnly, limite de tentativas.
// Só uma usuária (sistema pessoal): ela é criada uma vez no "primeiro acesso", protegido por
// BOOTSTRAP_SECRET, e depois essa rota se desliga sozinha.
import { z } from 'zod';
import { transaction, type Query } from './db';
import {
  clearSessionCookie,
  constantTimeEqual,
  getCookie,
  hashPassword,
  randomToken,
  SESSION_COOKIE,
  SESSION_DAYS,
  sessionCookie,
  sha256,
  verifyPassword,
} from './security';

export interface SessionUser {
  id: string;
  email: string;
}

const json = (body: unknown, init: ResponseInit = {}) => Response.json(body, init);
const fail = (status: number, message: string, headers?: HeadersInit) =>
  json({ error: { message } }, { status, headers });

export async function sessionUser(q: Query, request: Request): Promise<SessionUser | null> {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const rows = await q(
    `select u.id, u.email from auth.sessions s join auth.users u on u.id = s.user_id
      where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`,
    [await sha256(token)],
  );
  return (rows[0] as SessionUser | undefined) ?? null;
}

async function startSession(q: Query, user: SessionUser): Promise<Response> {
  const token = randomToken();
  await q(
    `insert into auth.sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3))`,
    [await sha256(token), user.id, SESSION_DAYS],
  );
  return json({ user }, { headers: { 'Set-Cookie': sessionCookie(token) } });
}

// Hash fixo para e-mail inexistente: mesmo custo de uma verificação real, o que evita
// revelar pelo tempo de resposta se o e-mail existe.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword('nao-e-uma-conta-real'));

const credentials = z.object({
  email: z.string().trim().max(254),
  password: z.string().min(1).max(256),
});

export async function login(q: Query, request: Request): Promise<Response> {
  const parsed = credentials.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(401, 'E-mail ou senha inválidos.');
  const email = parsed.data.email.toLowerCase();
  const emailHash = await sha256(email);
  const ipHash = await sha256(request.headers.get('CF-Connecting-IP') ?? 'desconhecido');

  const [attempts] = await q(
    `select count(*) filter (where email_hash = $1)::int as by_email,
            count(*) filter (where ip_hash = $2)::int as by_ip
       from auth.login_attempts where attempted_at > now() - interval '15 minutes'`,
    [emailHash, ipHash],
  );
  if (Number(attempts?.by_email ?? 0) >= 5 || Number(attempts?.by_ip ?? 0) >= 20) {
    return fail(429, 'Muitas tentativas. Aguarde alguns minutos.', { 'Retry-After': '900' });
  }

  const rows = await q('select id, email, password_hash from auth.users where lower(email) = $1', [
    email,
  ]);
  const user = rows[0] as (SessionUser & { password_hash: string }) | undefined;
  const valid = await verifyPassword(
    parsed.data.password,
    user?.password_hash ?? (await getDummyHash()),
  );
  if (!user || !valid) {
    await q('insert into auth.login_attempts (email_hash, ip_hash) values ($1, $2)', [
      emailHash,
      ipHash,
    ]);
    return fail(401, 'E-mail ou senha inválidos.');
  }

  // Limpeza oportunista: tentativas antigas e sessões vencidas ou encerradas.
  await q(
    `delete from auth.login_attempts where email_hash = $1 or attempted_at < now() - interval '1 day'`,
    [emailHash],
  );
  await q(
    `delete from auth.sessions
      where expires_at < now() or revoked_at < now() - interval '1 day'`,
  );
  return startSession(q, { id: user.id, email: user.email });
}

export async function logout(q: Query, request: Request): Promise<Response> {
  const token = getCookie(request, SESSION_COOKIE);
  if (token) {
    await q(
      'update auth.sessions set revoked_at = now() where token_hash = $1 and revoked_at is null',
      [await sha256(token)],
    );
  }
  return json({ ok: true }, { headers: { 'Set-Cookie': clearSessionCookie() } });
}

async function hasUser(q: Query): Promise<boolean> {
  return (await q('select exists (select 1 from auth.users) as v'))[0]?.v === true;
}

/** O primeiro acesso só existe enquanto não há usuária e o segredo está configurado. */
export async function setupAvailable(q: Query, secret: string | undefined): Promise<boolean> {
  return Boolean(secret) && !(await hasUser(q));
}

const setupInput = z.object({
  secret: z.string().min(1).max(512),
  email: z.email().max(254),
  password: z.string().min(12).max(256),
});

export async function setup(
  q: Query,
  request: Request,
  secret: string | undefined,
): Promise<Response> {
  if (!secret) return fail(404, 'Primeiro acesso indisponível.');
  const parsed = setupInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, 'Informe um e-mail válido e uma senha com pelo menos 12 caracteres.');
  }
  const secretOk = constantTimeEqual(await sha256(parsed.data.secret), await sha256(secret));
  if (!secretOk) return fail(401, 'Código de configuração inválido.');

  const passwordHash = await hashPassword(parsed.data.password);
  const email = parsed.data.email.toLowerCase();
  const user = await transaction(q, async () => {
    // Trava: dois pedidos simultâneos não criam duas usuárias.
    await q('select pg_advisory_xact_lock(4826157301)');
    if (await hasUser(q)) return null;
    const rows = await q(
      'insert into auth.users (email, password_hash) values ($1, $2) returning id, email',
      [email, passwordHash],
    );
    return rows[0] as unknown as SessionUser;
  });
  if (!user) return fail(409, 'O primeiro acesso já foi concluído.');
  return startSession(q, user);
}
