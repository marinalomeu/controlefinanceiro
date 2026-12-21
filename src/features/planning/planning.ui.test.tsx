import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, type Mock } from 'vitest';
import { todayInSaoPaulo } from '../../domain/dates';
import { addDays } from '../../domain/period';
import * as api from '../../lib/api';
import type { Transaction } from '../../lib/types';
import { accountsFixture, categoriesFixture } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { CategoryLimitsPanel, PendingPanel } from '../environment/PlanningPanels';
import { PlanningPage } from './PlanningPage';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn(),
  listCategories: vi.fn(),
  generateOccurrences: vi.fn(),
  listPlanned: vi.fn(),
  listRecurrences: vi.fn(),
  listOverdue: vi.fn(),
  listPendingTaxInvoices: vi.fn(),
  getCategoryStatus: vi.fn(),
  confirmPlanned: vi.fn(),
  setPlannedStatus: vi.fn(),
  updateTransaction: vi.fn(),
  setCategoryBudget: vi.fn(),
}));

const mocked = api as unknown as Record<string, Mock>;
const today = todayInSaoPaulo();

const planned: Transaction = {
  id: 'tx-luz',
  environment: 'PF',
  account_id: 'acc-pf',
  kind: 'despesa',
  category_id: 'cat-casa',
  description: 'Conta de luz',
  payment_method: 'pix',
  status: 'previsto',
  planned_amount: 20000,
  planned_date: addDays(today, -2),
  actual_amount: null,
  actual_date: null,
  invoice_tax_status: null,
  deleted_at: null,
  recurrence_id: 'rule-1',
  is_estimate: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.listCategories!.mockResolvedValue(categoriesFixture);
  mocked.generateOccurrences!.mockResolvedValue(undefined);
  mocked.listPlanned!.mockResolvedValue([planned]);
  mocked.listRecurrences!.mockResolvedValue([]);
  mocked.listOverdue!.mockResolvedValue([]);
  mocked.listPendingTaxInvoices!.mockResolvedValue([]);
  mocked.getCategoryStatus!.mockResolvedValue([]);
  for (const fn of ['confirmPlanned', 'setPlannedStatus', 'updateTransaction', 'setCategoryBudget'])
    mocked[fn]!.mockResolvedValue(undefined);
});

describe('planejamento', () => {
  it('mostra previsão atrasada e confirma com o valor real, preservando a previsão', async () => {
    const user = userEvent.setup();
    renderWithProviders(<PlanningPage />);
    const row = (await screen.findByText('Conta de luz')).closest('li')!;
    expect(within(row).getByText('Atrasado')).toBeInTheDocument();
    expect(within(row).getByText(/estimado/)).toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Confirmar' }));
    const value = screen.getByLabelText('Valor real (R$)');
    await user.clear(value);
    await user.type(value, '215,30');
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }));

    expect(mocked.confirmPlanned).toHaveBeenCalledWith('tx-luz', {
      account_id: 'acc-pf',
      actual_amount: 21530,
      actual_date: planned.planned_date,
    });
  });

  it('cancelar pede confirmação e não exclui', async () => {
    const user = userEvent.setup();
    renderWithProviders(<PlanningPage />);
    const row = (await screen.findByText('Conta de luz')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar previsão' }));
    expect(mocked.setPlannedStatus).toHaveBeenCalledWith('tx-luz', 'cancelado');
  });
});

describe('pendências', () => {
  it('lista atrasados e NF pendente no PJ, e marca NF emitida', async () => {
    const user = userEvent.setup();
    mocked.listOverdue!.mockResolvedValue([{ ...planned, environment: 'PJ', description: 'DAS' }]);
    mocked.listPendingTaxInvoices!.mockResolvedValue([
      {
        ...planned,
        id: 'tx-nf',
        environment: 'PJ',
        kind: 'receita',
        description: 'Cliente Fictício',
        status: 'realizado',
        actual_amount: 500000,
        actual_date: today,
        invoice_tax_status: 'pendente',
      },
    ]);
    renderWithProviders(<PendingPanel environment="PJ" invoices={[]} cardName={new Map()} />);
    expect(await screen.findByText('DAS')).toBeInTheDocument();
    await user.click(
      await screen.findByRole('button', { name: 'Marcar NF emitida: Cliente Fictício' }),
    );
    expect(mocked.updateTransaction).toHaveBeenCalledWith('tx-nf', {
      invoice_tax_status: 'emitida',
    });
  });

  it('sem pendências mostra estado vazio (fatura vencida sem compras não conta)', async () => {
    const empty = {
      invoice_id: 'inv-0',
      environment: 'PF' as const,
      card_id: 'card-1',
      reference_month: '2026-11-01',
      closing_date: '2026-11-01',
      due_date: '2026-11-10',
      total_amount: 0,
      items: 0,
      payment_id: null,
      paid_amount: null,
      payment_date: null,
      payment_account_id: null,
      status: 'vencida' as const,
    };
    renderWithProviders(<PendingPanel environment="PF" invoices={[empty]} cardName={new Map()} />);
    expect(await screen.findByText('Nada pendente.')).toBeInTheDocument();
    expect(mocked.listPendingTaxInvoices).not.toHaveBeenCalled();
  });
});

describe('limites por categoria', () => {
  it('mostra excedido e define limite para os próximos meses', async () => {
    const user = userEvent.setup();
    mocked.getCategoryStatus!.mockResolvedValue([
      {
        category_id: 'cat-casa',
        name: 'Casa',
        color: '#aaaaaa',
        archived: false,
        budget: 10000,
        spent: 12000,
        planned: 0,
        level: 'excedido',
      },
      {
        category_id: 'cat-lazer',
        name: 'Lazer',
        color: '#bbbbbb',
        archived: false,
        budget: null,
        spent: 3000,
        planned: 0,
        level: 'sem_limite',
      },
    ]);
    renderWithProviders(<CategoryLimitsPanel environment="PF" month="2026-12-01" />);
    expect(await screen.findByText('120% · Excedido')).toBeInTheDocument();
    expect(screen.getByRole('meter', { name: 'Casa: 120% do limite' })).toBeInTheDocument();
    expect(screen.getByText('Sem limite')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Definir limite de Lazer' }));
    await user.type(screen.getByLabelText('Limite mensal (vazio = sem limite)'), '500,00');
    await user.click(screen.getByRole('button', { name: 'Salvar limite' }));
    expect(mocked.setCategoryBudget).toHaveBeenCalledWith({
      categoryId: 'cat-lazer',
      month: '2026-12-01',
      amount: 50000,
      scope: 'futuros',
    });
  });
});
