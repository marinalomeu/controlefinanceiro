import type { MonthOverview } from '../lib/types';

/** Soma PF + PJ. Transferências entre ambientes já não são receita/despesa em nenhum dos lados. */
export function sumOverviews(a: MonthOverview, b: MonthOverview): MonthOverview {
  return {
    current_balance: a.current_balance + b.current_balance,
    income_received: a.income_received + b.income_received,
    income_pending: a.income_pending + b.income_pending,
    expenses_month: a.expenses_month + b.expenses_month,
    expenses_pending: a.expenses_pending + b.expenses_pending,
    invoices_pending: a.invoices_pending + b.invoices_pending,
    overdue_count: a.overdue_count + b.overdue_count,
    projected_balance: a.projected_balance + b.projected_balance,
    pending_outflows: a.pending_outflows + b.pending_outflows,
    pending_inflows: a.pending_inflows + b.pending_inflows,
    after_bills_balance: a.after_bills_balance + b.after_bills_balance,
  };
}
