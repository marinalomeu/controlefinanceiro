import type { InvoiceSummary } from '../../lib/types';

const monthFormatter = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** Faturas são identificadas pelo mês de vencimento (como nos bancos). */
export function invoiceTitle(invoice: Pick<InvoiceSummary, 'due_date'>): string {
  const text = monthFormatter.format(new Date(`${invoice.due_date}T00:00:00Z`));
  return `Fatura de ${text}`;
}

/** Fatura em aberto (ciclo corrente) e próxima a pagar (fechada ou vencida, não paga). */
export function currentInvoices(invoices: InvoiceSummary[]): {
  open: InvoiceSummary | undefined;
  toPay: InvoiceSummary | undefined;
} {
  const sorted = [...invoices].sort((a, b) => a.reference_month.localeCompare(b.reference_month));
  return {
    open: sorted.find((i) => i.status === 'aberta'),
    toPay: sorted.find(
      (i) => (i.status === 'fechada' || i.status === 'vencida') && i.total_amount > 0,
    ),
  };
}
