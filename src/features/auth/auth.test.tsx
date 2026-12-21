import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { vi } from 'vitest';
import { AuthContext, type AuthState } from './AuthContext';
import { AppRoutes } from '../../app/AppRoutes';

function renderApp(auth: Partial<AuthState>, path = '/') {
  const value: AuthState = {
    session: null,
    loading: false,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...auth,
  };
  render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  return value;
}

const fakeSession = { access_token: 'x', user: { id: 'u' } } as unknown as Session;

describe('rotas protegidas', () => {
  it('redireciona visitante não autenticado para o login', () => {
    renderApp({}, '/pj');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByText('Pessoa Jurídica')).not.toBeInTheDocument();
  });

  it('não oferece cadastro público', () => {
    renderApp({}, '/login');
    expect(screen.queryByText(/cadastr|criar conta/i)).not.toBeInTheDocument();
  });

  it('mostra carregamento enquanto a sessão é verificada', () => {
    renderApp({ loading: true }, '/pf');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
  });

  it('permite acesso autenticado e navegação PF/PJ/Consolidado', async () => {
    renderApp({ session: fakeSession }, '/');
    expect(screen.getByRole('heading', { name: 'Pessoa Física' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Consolidado' }));
    expect(screen.getByRole('heading', { name: 'Consolidado' })).toBeInTheDocument();
  });

  it('sair chama signOut', async () => {
    const auth = renderApp({ session: fakeSession }, '/pf');
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe('login', () => {
  it('envia credenciais e exibe erro genérico', async () => {
    const signIn = vi.fn().mockResolvedValue({ ok: false, message: 'E-mail ou senha inválidos.' });
    renderApp({ signIn }, '/login');
    await userEvent.type(screen.getByLabelText('E-mail'), ' marina@exemplo.test ');
    await userEvent.type(screen.getByLabelText('Senha'), 'segredo-ficticio');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(signIn).toHaveBeenCalledWith('marina@exemplo.test', 'segredo-ficticio');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
  });
});
