import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { AuthContext, type AuthState } from './AuthContext';

export function AuthProvider({
  client,
  children,
}: {
  client: SupabaseClient;
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = client.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      loading,
      async signIn(email, password) {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (!error) return { ok: true };
        // Mensagem genérica: não revela se o e-mail existe.
        if (error.status === 400 || error.status === 401) {
          return { ok: false, message: 'E-mail ou senha inválidos.' };
        }
        if (error.status === 429) {
          return { ok: false, message: 'Muitas tentativas. Aguarde alguns minutos.' };
        }
        return { ok: false, message: 'Não foi possível entrar. Verifique sua conexão.' };
      },
      async signOut() {
        await client.auth.signOut();
      },
    }),
    [client, session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
