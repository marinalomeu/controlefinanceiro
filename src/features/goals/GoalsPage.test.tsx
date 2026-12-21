import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, type Mock } from 'vitest';
import * as api from '../../lib/api';
import type { GoalProgress, Wish } from '../../lib/types';
import { accountsFixture } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { GoalsPage } from './GoalsPage';

vi.mock('../../lib/api', () => ({
  listAccounts: vi.fn(),
  listGoals: vi.fn(),
  listWishes: vi.fn(),
  listReserveMovements: vi.fn(),
  createGoal: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
  createReserveMovement: vi.fn(),
  convertWishToGoal: vi.fn(),
  createWish: vi.fn(),
  deleteWish: vi.fn(),
}));

const mocked = api as unknown as Record<string, Mock>;

const viagem: GoalProgress = {
  goal_id: 'goal-1',
  environment: 'PF',
  title: 'Viagem',
  target_amount: 750000,
  account_id: null,
  archived_at: null,
  saved_amount: 50000,
  remaining_amount: 700000,
};
const bicicleta: Wish = {
  id: 'wish-1',
  environment: 'PF',
  title: 'Bicicleta',
  target_amount: 300000,
  notes: null,
  converted_goal_id: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocked.listAccounts!.mockResolvedValue(accountsFixture);
  mocked.listGoals!.mockResolvedValue([viagem]);
  mocked.listWishes!.mockResolvedValue([bicicleta]);
  mocked.listReserveMovements!.mockResolvedValue([]);
  for (const fn of [
    'createGoal',
    'updateGoal',
    'deleteGoal',
    'createReserveMovement',
    'convertWishToGoal',
    'createWish',
    'deleteWish',
  ])
    mocked[fn]!.mockResolvedValue(undefined);
});

describe('metas', () => {
  it('meta 7500 com aporte 500 mostra 7000 restantes e marca virtual', async () => {
    renderWithProviders(<GoalsPage />);
    const card = (await screen.findByRole('heading', { name: 'Viagem' })).closest('li')!;
    expect(card).toHaveTextContent('Faltam R$ 7.000,00');
    expect(card).toHaveTextContent('Virtual');
    expect(within(card).getByRole('meter', { name: 'Viagem: 6% da meta' })).toBeInTheDocument();
  });

  it('aporte em meta virtual envia só a meta, sem conta', async () => {
    const user = userEvent.setup();
    renderWithProviders(<GoalsPage />);
    const card = (await screen.findByRole('heading', { name: 'Viagem' })).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Aportar' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('não mexe em saldo bancário');
    await user.type(within(dialog).getByLabelText('Valor (R$)'), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(mocked.createReserveMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        account_id: null,
        goal_id: 'goal-1',
        kind: 'guardar',
        amount: 50000,
      }),
    );
  });

  it('nova meta vinculada a uma conta', async () => {
    const user = userEvent.setup();
    renderWithProviders(<GoalsPage />);
    await user.click(await screen.findByRole('button', { name: 'Nova meta' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Nome da meta'), 'Reserva de emergência');
    await user.type(within(dialog).getByLabelText('Valor-alvo (R$)'), '10.000,00');
    await user.selectOptions(
      within(dialog).getByLabelText('Onde fica o dinheiro'),
      'Reserva em Inter PF',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Salvar meta' }));
    expect(mocked.createGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        environment: 'PF',
        title: 'Reserva de emergência',
        target_amount: 1000000,
        account_id: 'acc-pf',
      }),
    );
  });
});

describe('desejos', () => {
  it('desejo vira meta com o valor sugerido', async () => {
    const user = userEvent.setup();
    renderWithProviders(<GoalsPage />);
    const row = (await screen.findByText('Bicicleta')).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Virar meta' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Valor-alvo (R$)')).toHaveValue('3.000,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar meta' }));
    expect(mocked.convertWishToGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        wishId: 'wish-1',
        title: 'Bicicleta',
        target: 300000,
        accountId: null,
      }),
    );
  });
});
