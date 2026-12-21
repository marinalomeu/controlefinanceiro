import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { AppRoutes } from '../../app/AppRoutes';
import { renderWithProviders } from '../../test/render';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn().mockResolvedValue([]),
  listCategories: vi.fn().mockResolvedValue([]),
  listLedger: vi.fn().mockResolvedValue([]),
  listCards: vi.fn().mockResolvedValue([]),
  listExpenses: vi.fn().mockResolvedValue([]),
  listInvoices: vi.fn().mockResolvedValue([]),
  listOverdue: vi.fn().mockResolvedValue([]),
  listPendingTaxInvoices: vi.fn().mockResolvedValue([]),
  getMonthOverview: vi.fn().mockResolvedValue({
    current_balance: 0,
    income_received: 0,
    income_pending: 0,
    expenses_month: 0,
    expenses_pending: 0,
    invoices_pending: 0,
    overdue_count: 0,
    projected_balance: 0,
    pending_outflows: 0,
    pending_inflows: 0,
    after_bills_balance: 0,
  }),
  getCategoryStatus: vi.fn().mockResolvedValue([]),
}));

describe('rotas protegidas', () => {
  it('redireciona visitante não autenticado para o login', () => {
    renderWithProviders(<AppRoutes />, { path: '/pj', auth: { session: null } });
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByText('Pessoa Jurídica')).not.toBeInTheDocument();
  });

  it('não oferece cadastro público', () => {
    renderWithProviders(<AppRoutes />, { path: '/login', auth: { session: null } });
    expect(screen.queryByText(/cadastr|criar conta/i)).not.toBeInTheDocument();
  });

  it('mostra carregamento enquanto a sessão é verificada', () => {
    renderWithProviders(<AppRoutes />, { path: '/pf', auth: { session: null, loading: true } });
    expect(screen.getByRole('status')).toHaveTextContent('Carregando');
  });

  it('permite acesso autenticado e navegação PF/PJ', async () => {
    renderWithProviders(<AppRoutes />, { path: '/' });
    expect(await screen.findByRole('heading', { name: 'Pessoa Física' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'PJ' }));
    expect(await screen.findByRole('heading', { name: 'Pessoa Jurídica' })).toBeInTheDocument();
  });

  it('sair chama signOut', async () => {
    const { auth } = renderWithProviders(<AppRoutes />, { path: '/pf' });
    await userEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe('login', () => {
  it('envia credenciais e exibe erro genérico', async () => {
    const signIn = vi.fn().mockResolvedValue({ ok: false, message: 'E-mail ou senha inválidos.' });
    renderWithProviders(<AppRoutes />, { path: '/login', auth: { session: null, signIn } });
    await userEvent.type(screen.getByLabelText('E-mail'), ' marina@exemplo.test ');
    await userEvent.type(screen.getByLabelText('Senha'), 'segredo-ficticio');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(signIn).toHaveBeenCalledWith('marina@exemplo.test', 'segredo-ficticio');
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
  });
});
