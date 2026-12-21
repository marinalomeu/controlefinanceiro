// Cloudflare Worker: /api/* é a API (login e operações de dados); o resto é o app (dist/).
import { asUser, withConnection, type DbError, type Query } from './db';
import { login, logout, sessionUser, setup, setupAvailable } from './auth';
import { OPS } from './ops';

export interface Env {
  DATABASE_URL?: string;
  BOOTSTRAP_SECRET?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

// Erros de regra de negócio (P0001) têm mensagem escrita em português no banco e podem ir à
// tela. Dos demais, o cliente recebe só o código; detalhes técnicos ficam no log do Worker.
const CLIENT_ERRORS = /^(P0001|P0002|23\d{3}|22\d{3}|42501)$/;

function dbErrorResponse(error: unknown): Response {
  const e = (error ?? {}) as DbError;
  if (e.code && CLIENT_ERRORS.test(e.code)) {
    const status = e.code === 'P0002' ? 404 : e.code === '42501' ? 403 : 400;
    return json(
      { error: { code: e.code, message: e.code === 'P0001' ? e.message : undefined } },
      status,
    );
  }
  console.error('[api] erro inesperado', error);
  return json({ error: { message: 'Erro interno.' } }, 500);
}

/** Escrita só do próprio site e só em JSON (defesa extra além do cookie SameSite=Strict). */
function rejectCrossSite(request: Request): boolean {
  if (request.method === 'GET') return false;
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return true;
  return !(request.headers.get('Content-Type') ?? '').startsWith('application/json');
}

async function runOp(q: Query, request: Request, name: string): Promise<Response> {
  const operation = Object.hasOwn(OPS, name) ? OPS[name] : undefined;
  if (!operation) return json({ error: { message: 'Operação desconhecida.' } }, 404);
  const user = await sessionUser(q, request);
  if (!user) return json({ error: { code: 'SESSAO', message: 'Sessão expirada.' } }, 401);
  const parsed = operation.input.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success)
    return json({ error: { code: 'ENTRADA', message: 'Dados inválidos.' } }, 400);
  try {
    const data = await asUser(q, user.id, () => operation.run(q, parsed.data));
    return json({ data });
  } catch (error) {
    return dbErrorResponse(error);
  }
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (rejectCrossSite(request)) return json({ error: { message: 'Origem não permitida.' } }, 403);
  if (!env.DATABASE_URL) return json({ error: { message: 'Serviço não configurado.' } }, 503);

  return withConnection(env.DATABASE_URL, async (q) => {
    const route = `${request.method} ${pathname}`;
    switch (route) {
      case 'POST /api/auth/login':
        return login(q, request);
      case 'POST /api/auth/logout':
        return logout(q, request);
      case 'GET /api/auth/me': {
        const user = await sessionUser(q, request);
        return user ? json({ user }) : json({ error: { code: 'SESSAO' } }, 401);
      }
      case 'GET /api/auth/setup':
        return json({ available: await setupAvailable(q, env.BOOTSTRAP_SECRET) });
      case 'POST /api/auth/setup':
        return setup(q, request, env.BOOTSTRAP_SECRET);
    }
    const match = /^\/api\/op\/([A-Za-z]+)$/.exec(pathname);
    if (match && request.method === 'POST') return runOp(q, request, match[1]!);
    return json({ error: { message: 'Rota não encontrada.' } }, 404);
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    let response: Response;
    try {
      response = await handleApi(request, env);
    } catch (error) {
      console.error('[api] falha', error);
      response = json({ error: { message: 'Erro interno.' } }, 500);
    }
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    return new Response(response.body, { status: response.status, headers });
  },
};
