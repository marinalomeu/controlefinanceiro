import type { MonthOverview } from '../lib/types';
import { sumOverviews } from './consolidated';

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

it('soma PF e PJ campo a campo', () => {
  const pf = { ...zero, current_balance: 50000, expenses_month: 1000, overdue_count: 1 };
  const pj = { ...zero, current_balance: 200000, income_received: 500000, overdue_count: 2 };
  expect(sumOverviews(pf, pj)).toEqual({
    ...zero,
    current_balance: 250000,
    income_received: 500000,
    expenses_month: 1000,
    overdue_count: 3,
  });
});
