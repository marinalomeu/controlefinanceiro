import type { ReactNode } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { vi } from 'vitest';
import { AuthContext, type AuthState } from '../features/auth/AuthContext';

export const fakeSession = { access_token: 'x', user: { id: 'u' } } as unknown as Session;

export function renderWithProviders(
  ui: ReactNode,
  { path = '/', auth = {} }: { path?: string; auth?: Partial<AuthState> } = {},
) {
  const authValue: AuthState = {
    session: fakeSession,
    loading: false,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...auth,
  };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth: authValue, queryClient };
}
