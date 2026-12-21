import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, type Mock } from 'vitest';
import * as api from '../lib/api';
import type { MonthOverview } from '../lib/types';
import { accountsFixture } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import { HIDE_VALUES_KEY } from '../ui/hideValuesContext';
import { AppRoutes } from './AppRoutes';

vi.mock('../lib/api', () => ({
  listAccounts: vi.fn(),
  listCategories: vi.fn().mockResolvedValue([]),
  listLedger: vi.fn().mockResolvedValue([]),
  listCards: vi.fn().mockResolvedValue([]),
  listExpenses: vi.fn().mockResolvedValue([]),
  listInvoices: vi.fn().mockResolvedValue([]),
  listOverdue: vi.fn().mockResolvedValue([]),
  listPendingTaxInvoices: vi.fn().mockResolvedValue([]),
  getMonthOverview: vi.fn(),
  getCategoryStatus: vi.fn().mockResolvedValue([]),
}));

const mocked = api as unknown as Record<string, Mock>;
const zero: MonthOverview = {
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
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.getMonthOverview!.mockImplementation((env: string) =>
    Promise.resolve(
      env === 'PF'
        ? {
            ...zero,
            expenses_month: 10000,
            current_balance: 200000,
            after_bills_balance: 190000,
            projected_balance: 190000,
          }
        : {
            ...zero,
            current_balance: 250000,
            after_bills_balance: 250000,
            projected_balance: 250000,
          },
    ),
  );
});

describe('ocultar valores', () => {
  it('oculta todos os valores, lembra a preferência e pode mostrar de novo', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppRoutes />, { path: '/pf' });
    const card = await screen.findByRole('link', { name: /Inter PF/ });
    expect(card).toHaveTextContent('R$ 2.000,00');

    await user.click(screen.getByRole('button', { name: 'Ocultar valores' }));
    expect(card).not.toHaveTextContent('2.000');
    expect(within(card).getByLabelText('valor oculto')).toHaveTextContent('R$ ••••');
    expect(screen.getByRole('main')).not.toHaveTextContent(/R\$ \d/);
    expect(localStorage.getItem(HIDE_VALUES_KEY)).toBe('1');

    await user.click(screen.getByRole('button', { name: 'Mostrar valores' }));
    expect(card).toHaveTextContent('R$ 2.000,00');
    expect(localStorage.getItem(HIDE_VALUES_KEY)).toBe('0');
  });

  it('começa oculto quando a preferência está salva', async () => {
    localStorage.setItem(HIDE_VALUES_KEY, '1');
    renderWithProviders(<AppRoutes />, { path: '/pf' });
    const card = await screen.findByRole('link', { name: /Inter PF/ });
    expect(card).not.toHaveTextContent('2.000');
  });
});

describe('consolidado', () => {
  it('soma PF e PJ, é somente leitura e não oferece lançamento', async () => {
    renderWithProviders(<AppRoutes />, { path: '/consolidado' });
    const table = await screen.findByRole('table');
    const despesas = within(table).getByRole('row', { name: /Despesas do mês/ });
    expect(despesas).toHaveTextContent('R$ 100,00R$ 0,00R$ 100,00');
    const projecao = within(table).getByRole('row', { name: /Caixa projetado/ });
    expect(projecao).toHaveTextContent('R$ 4.400,00');
    // Caixa atual PF 2000 + PJ 2500, no topo.
    const caixa = screen.getByRole('region', { name: 'Projeção de caixa' });
    expect(within(caixa).getByText('Caixa atual').nextElementSibling).toHaveTextContent(
      'R$ 4.500,00',
    );
    expect(screen.queryByRole('button', { name: 'Lançamento rápido' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Novo lançamento/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Inter PF/ })).not.toBeInTheDocument();
  });
});
