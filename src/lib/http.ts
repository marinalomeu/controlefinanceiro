// Cliente HTTP da API do Worker. O cookie de sessão (HttpOnly) vai automaticamente.
import { ApiError } from './errors';

export const SESSION_EXPIRED_EVENT = 'cf:sessao-expirada';

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError('REDE');
  }
  const body = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: { code?: string; message?: string };
  };
  if (!response.ok) {
    const code =
      body.error?.code ?? (response.status === 401 ? 'SESSAO' : `HTTP${response.status}`);
    if (code === 'SESSAO' && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(code, body.error?.message);
  }
  return body as T;
}

/** Executa uma operação de dados da API e devolve o resultado. */
export async function call<T = null>(op: string, input: object = {}): Promise<T> {
  const body = await request<{ data: T }>(`/api/op/${op}`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return body.data;
}
