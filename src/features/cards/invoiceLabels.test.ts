import type { InvoiceSummary } from '../../lib/types';
import { currentInvoices, invoiceTitle } from './invoiceLabels';

const inv = (month: string, status: InvoiceSummary['status'], total = 1000): InvoiceSummary => ({
  invoice_id: month,
  environment: 'PF',
  card_id: 'k',
  reference_month: `${month}-01`,
  closing_date: `${month}-10`,
  due_date: `${month}-17`,
  total_amount: total,
  items: 1,
  payment_id: null,
  paid_amount: null,
  payment_date: null,
  payment_account_id: null,
  status,
});

it('título pelo mês de vencimento', () => {
  expect(invoiceTitle({ due_date: '2027-01-05' })).toBe('Fatura de janeiro de 2027');
});

it('identifica fatura aberta e a próxima a pagar', () => {
  const r = currentInvoices([
    inv('2027-01', 'aberta'),
    inv('2026-12', 'fechada'),
    inv('2026-11', 'paga'),
    inv('2026-10', 'vencida', 0),
  ]);
  expect(r.open?.invoice_id).toBe('2027-01');
  expect(r.toPay?.invoice_id).toBe('2026-12');
});
