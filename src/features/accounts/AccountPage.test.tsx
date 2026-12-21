import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { vi, type Mock } from 'vitest';
import * as api from '../../lib/api';
import { accountsFixture, categoriesFixture } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { EnvironmentPage } from '../environment/EnvironmentPage';
import { AccountPage } from './AccountPage';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn(),
  listCategories: vi.fn(),
  listLedger: vi.fn(),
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
  getStatement: vi.fn(),
  listGoals: vi.fn().mockResolvedValue([]),
  listReserveMovements: vi.fn().mockResolvedValue([]),
  createReserveMovement: vi.fn().mockResolvedValue(undefined),
  deleteTransaction: vi.fn(),
}));

const mocked = api as unknown as Record<string, Mock>;

beforeEach(() => {
  vi.clearAllMocks();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.listCategories!.mockResolvedValue(categoriesFixture);
  mocked.listLedger!.mockResolvedValue([]);
  mocked.deleteTransaction!.mockResolvedValue(undefined);
  mocked.getStatement!.mockResolvedValue({
    openingBalance: 690000,
    entries: [
      {
        entry_date: '2026-12-05',
        source: 'despesa',
        source_id: 't1',
        description: 'Conta de luz',
        category_id: 'cat-luz',
        payment_method: 'debito',
        counterpart_account_id: null,
        amount: -15000,
        running_balance: 675000,
      },
    ],
  });
});

it('card da conta mostra apenas o disponível', async () => {
  renderWithProviders(<EnvironmentPage environment="PF" />);
  const card = await screen.findByRole('link', { name: /Inter PF/ });
  expect(card).toHaveTextContent('R$ 2.000,00');
  expect(card).not.toHaveTextContent('7.000');
});

it('detalhe da conta mostra disponível, reservado e total; exclusão pede confirmação', async () => {
  renderWithProviders(
    <Routes>
      <Route path="/conta/:id" element={<AccountPage />} />
    </Routes>,
    { path: '/conta/acc-pf' },
  );
  expect(await screen.findByText('Disponível')).toBeInTheDocument();
  const cards = screen.getByText('Total').closest('dl')!;
  expect(within(cards).getByText('R$ 2.000,00')).toBeInTheDocument();
  expect(within(cards).getByText('R$ 5.000,00')).toBeInTheDocument();
  expect(within(cards).getByText('R$ 7.000,00')).toBeInTheDocument();

  expect(await screen.findByText('Conta de luz')).toBeInTheDocument();
  expect(screen.getByText('Casa › Luz')).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
  const dialog = screen.getByRole('dialog', { name: 'Excluir movimento' });
  expect(mocked.deleteTransaction).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }));
  expect(mocked.deleteTransaction).toHaveBeenCalledWith('t1');
});

it('guardar na reserva da conta envia o movimento com a conta', async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <Routes>
      <Route path="/conta/:id" element={<AccountPage />} />
    </Routes>,
    { path: '/conta/acc-pf' },
  );
  const section = await screen.findByRole('region', { name: 'Reservas' });
  await user.click(within(section).getByRole('button', { name: 'Guardar' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Disponível: R$ 2.000,00');
  await user.type(within(dialog).getByLabelText('Valor (R$)'), '300,00');
  await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  expect(mocked.createReserveMovement).toHaveBeenCalledWith(
    expect.objectContaining({
      account_id: 'acc-pf',
      goal_id: null,
      kind: 'guardar',
      amount: 30000,
    }),
  );
});
