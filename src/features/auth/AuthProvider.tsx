import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AuthContext, type AuthState, type AuthUser, type SignInResult } from './AuthContext';
import { request, SESSION_EXPIRED_EVENT } from '../../lib/http';
import { ApiError } from '../../lib/errors';

interface Props {
  /** Chamado ao sair (ou quando a sessão expira), para descartar dados em cache. */
  onSignOut?: () => void;
  children: ReactNode;
}

function failure(error: unknown, fallback: string): SignInResult {
  if (error instanceof ApiError && error.code !== 'REDE' && !error.code.startsWith('HTTP5')) {
    return { ok: false, message: error.message !== error.code ? error.message : fallback };
  }
  return { ok: false, message: 'Não foi possível entrar. Verifique sua conexão.' };
}

export function AuthProvider({ onSignOut, children }: Props) {
  const [session, setSession] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const onSignOutRef = useRef(onSignOut);
  useEffect(() => {
    onSignOutRef.current = onSignOut;
  }, [onSignOut]);

  const ended = useCallback(() => {
    setSession(null);
    onSignOutRef.current?.();
  }, []);

  useEffect(() => {
    let active = true;
    request<{ user: AuthUser }>('/api/auth/me')
      .then((body) => active && setSession(body.user))
      .catch(() => active && setSession(null))
      .finally(() => active && setLoading(false));
    window.addEventListener(SESSION_EXPIRED_EVENT, ended);
    return () => {
      active = false;
      window.removeEventListener(SESSION_EXPIRED_EVENT, ended);
    };
  }, [ended]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading,
      async signIn(email, password) {
        try {
          const body = await request<{ user: AuthUser }>('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          });
          setSession(body.user);
          return { ok: true };
        } catch (error) {
          // Mensagem genérica do servidor: não revela se o e-mail existe.
          return failure(error, 'E-mail ou senha inválidos.');
        }
      },
      async setup(secret, email, password) {
        try {
          const body = await request<{ user: AuthUser }>('/api/auth/setup', {
            method: 'POST',
            body: JSON.stringify({ secret, email, password }),
          });
          setSession(body.user);
          return { ok: true };
        } catch (error) {
          return failure(error, 'Não foi possível concluir o primeiro acesso.');
        }
      },
      async signOut() {
        await request('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
        ended();
      },
    }),
    [session, loading, ended],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
