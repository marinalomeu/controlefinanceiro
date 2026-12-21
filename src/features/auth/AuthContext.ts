import { createContext, useContext } from 'react';

export interface AuthUser {
  id: string;
  email: string;
}

export type SignInResult = { ok: true } | { ok: false; message: string };

export interface AuthState {
  /** Usuária logada (sessão validada pelo servidor) ou null. */
  session: AuthUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  /** Primeiro acesso: cria a única usuária (exige o código de configuração) e entra. */
  setup: (secret: string, email: string, password: string) => Promise<SignInResult>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
