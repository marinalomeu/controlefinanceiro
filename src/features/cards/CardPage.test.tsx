import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { vi, type Mock } from 'vitest';
import * as api from '../../lib/api';
import type { InvoiceSummary } from '../../lib/types';
import { accountsFixture, cardsFixture, categoriesFixture } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { todayInSaoPaulo } from '../../domain/dates';
import { CardPage } from './CardPage';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn(),
  listCategories: vi.fn(),
  listCards: vi.fn(),
  listInvoices: vi.fn(),
  listInstallments: vi.fn(),
  payInvoice: vi.fn(),
  updatePayment: vi.fn(),
  undoPayment: vi.fn(),
}));

const mocked = api as unknown as Record<string, Mock>;

const invoice: InvoiceSummary = {
  invoice_id: 'inv-nov',
  environment: 'PF',
  card_id: 'card-pf',
  reference_month: '2026-11-01',
  closing_date: '2026-11-10',
  due_date: '2026-11-17',
  total_amount: 15000,
  items: 2,
  payment_id: null,
  paid_amount: null,
  payment_date: null,
  payment_account_id: null,
  status: 'fechada',
};

const installments = [
  {
    purchase_id: 'p1',
    invoice_id: 'inv-nov',
    number: 1,
    installments: 1,
    amount: 5000,
    description: 'Feira',
    category_id: 'cat-luz',
    purchase_date: '2026-11-03',
    purchase_amount: 5000,
  },
  {
    purchase_id: 'p2',
    invoice_id: 'inv-nov',
    number: 2,
    installments: 3,
    amount: 10000,
    description: 'Cadeira',
    category_id: 'cat-casa',
    purchase_date: '2026-10-09',
    purchase_amount: 30000,
  },
];

function renderCard() {
  renderWithProviders(
    <Routes>
      <Route path="/cartao/:id" element={<CardPage />} />
    </Routes>,
    { path: '/cartao/card-pf' },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.listCategories!.mockResolvedValue(categoriesFixture);
  mocked.listCards!.mockResolvedValue(cardsFixture);
  mocked.listInvoices!.mockResolvedValue([invoice]);
  mocked.listInstallments!.mockResolvedValue(installments);
  mocked.payInvoice!.mockResolvedValue(undefined);
});

it('fatura com compras de 50 e 100 mostra 150, expansível em compras com parcela', async () => {
  renderCard();
  const title = await screen.findByText('Fatura de novembro de 2026');
  const invoiceEl = title.closest('details')!;
  expect(within(invoiceEl).getByText('R$ 150,00')).toBeInTheDocument();
  expect(await within(invoiceEl).findByText('Feira')).toBeInTheDocument();
  expect(within(invoiceEl).getByText('(2/3)')).toBeInTheDocument();
  expect(within(invoiceEl).getByText('Fechada')).toBeInTheDocument();
});

it('pagamento usa o total como sugestão, conta do mesmo ambiente e data de hoje', async () => {
  renderCard();
  await userEvent.click(await screen.findByRole('button', { name: 'Pagar fatura' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByLabelText('Valor pago (R$)')).toHaveValue('150,00');
  const options = within(within(dialog).getByLabelText('Conta')).getAllByRole('option');
  expect(options.map((o) => o.textContent)).toEqual(['Selecione…', 'Inter PF']);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Confirmar pagamento' }));
  expect(mocked.payInvoice).toHaveBeenCalledWith(
    expect.objectContaining({
      invoice_id: 'inv-nov',
      account_id: 'acc-pf',
      amount: 15000,
      payment_date: todayInSaoPaulo(),
    }),
  );
});

it('fatura paga com valor diferente mostra a diferença para conciliar', async () => {
  mocked.listInvoices!.mockResolvedValue([
    {
      ...invoice,
      status: 'paga',
      payment_id: 'pay1',
      paid_amount: 13000,
      payment_date: '2026-11-17',
      payment_account_id: 'acc-pf',
    },
  ]);
  renderCard();
  expect(await screen.findByText(/Diferença entre compras e valor pago/)).toHaveTextContent(
    '+R$ 20,00',
  );
  expect(screen.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Desfazer pagamento' })).toBeInTheDocument();
});
