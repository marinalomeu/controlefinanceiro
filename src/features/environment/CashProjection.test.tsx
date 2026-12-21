import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/render';
import type { MonthOverview } from '../../lib/types';
import { CashProjection } from './CashProjection';

// Exemplo aprovado: 5000 disponíveis, 2300 a pagar, 1000 a receber -> 5000 / 2700 / 3700.
const overview: MonthOverview = {
  current_balance: 500000,
  income_received: 0,
  income_pending: 100000,
  expenses_month: 0,
  expenses_pending: 230000,
  invoices_pending: 0,
  overdue_count: 0,
  projected_balance: 370000,
  pending_outflows: 230000,
  pending_inflows: 100000,
  after_bills_balance: 270000,
};

const value = (label: string) => screen.getByText(label).nextElementSibling;

it('mostra caixa atual, após contas e projetado, como simulação', () => {
  renderWithProviders(<CashProjection overview={overview} monthEnd="2999-12-31" />);
  expect(value('Caixa atual')).toHaveTextContent('R$ 5.000,00');
  expect(value('Após contas previstas')).toHaveTextContent('R$ 2.700,00');
  expect(value('Caixa projetado')).toHaveTextContent('R$ 3.700,00');
  const region = screen.getByRole('region', { name: 'Projeção de caixa' });
  expect(within(region).getByText(/a pagar/)).toHaveTextContent('R$ 2.300,00');
  expect(within(region).getByText(/a receber/)).toHaveTextContent('R$ 1.000,00');
  expect(region).toHaveTextContent('Simulação até 31/12/2999');
  expect(region).toHaveTextContent('Não altera saldos');
});

it('mês encerrado mostra só o realizado, sem simulação', () => {
  renderWithProviders(<CashProjection overview={overview} monthEnd="2000-01-31" />);
  expect(value('Disponível no fim do mês')).toHaveTextContent('R$ 3.700,00');
  expect(screen.queryByText('Após contas previstas')).not.toBeInTheDocument();
});
