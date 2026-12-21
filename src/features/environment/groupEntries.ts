import type { Cents } from '../../domain/money';
import {
  PAYMENT_METHOD_LABEL,
  type ExpenseEntry,
  type LedgerEntry,
  type LedgerSource,
  type PaymentMethod,
} from '../../lib/types';

/** Item da lista mensal: movimento de caixa ou compra no cartão (pela data da compra). */
export interface MonthItem {
  source: LedgerSource | 'compra_cartao';
  source_id: string;
  entry_date: string;
  amount: Cents;
  description: string;
  category_id: string | null;
  payment_method: PaymentMethod | null;
  account_id: string | null;
  counterpart_account_id: string | null;
  card_id: string | null;
  installments: number;
}

export interface EntryGroup {
  key: string;
  label: string;
  total: Cents;
  entries: MonthItem[];
}

export function toMonthItems(ledger: LedgerEntry[], expenses: ExpenseEntry[]): MonthItem[] {
  const fromLedger = ledger
    .filter((e) => e.source !== 'saldo_inicial')
    .map<MonthItem>((e) => ({ ...e, card_id: null, installments: 1 }));
  const purchases = expenses
    .filter((e) => e.source === 'compra_cartao')
    .map<MonthItem>((e) => ({
      source: 'compra_cartao',
      source_id: e.source_id,
      entry_date: e.entry_date,
      amount: -e.amount,
      description: e.description,
      category_id: e.category_id,
      payment_method: 'credito',
      account_id: null,
      counterpart_account_id: null,
      card_id: e.card_id,
      installments: e.installments,
    }));
  return [...fromLedger, ...purchases].sort((a, b) => b.entry_date.localeCompare(a.entry_date));
}

const ORDER = [
  'receitas',
  'pix',
  'debito',
  'credito',
  'outros',
  'faturas',
  'transferencias',
  'ajustes',
];

function groupKey(e: MonthItem): { key: string; label: string } {
  if (e.source === 'receita') return { key: 'receitas', label: 'Receitas' };
  if ((e.source === 'despesa' || e.source === 'compra_cartao') && e.payment_method) {
    return { key: e.payment_method, label: PAYMENT_METHOD_LABEL[e.payment_method] };
  }
  if (e.source === 'pagamento_fatura') return { key: 'faturas', label: 'Faturas pagas' };
  if (e.source === 'transferencia_entrada' || e.source === 'transferencia_saida') {
    return { key: 'transferencias', label: 'Transferências' };
  }
  return { key: 'ajustes', label: 'Ajustes de saldo' };
}

/** Agrupa por receitas, forma de pagamento das despesas, faturas pagas, transferências e ajustes. */
export function groupEntries(entries: MonthItem[]): EntryGroup[] {
  const groups = new Map<string, EntryGroup>();
  for (const e of entries) {
    const { key, label } = groupKey(e);
    const g = groups.get(key) ?? { key, label, total: 0, entries: [] };
    g.total += e.amount;
    g.entries.push(e);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
}

/**
 * Totais do período. Despesas por competência incluem compras no cartão (valor integral, no mês
 * da compra); o pagamento da fatura é saída de caixa, não despesa. Transferências e ajustes
 * não são receita nem despesa.
 */
export function summarize(entries: MonthItem[]): {
  income: Cents;
  expenses: Cents;
  invoicePayments: Cents;
} {
  let income = 0;
  let expenses = 0;
  let invoicePayments = 0;
  for (const e of entries) {
    if (e.source === 'receita') income += e.amount;
    if (e.source === 'despesa' || e.source === 'compra_cartao') expenses += -e.amount;
    if (e.source === 'pagamento_fatura') invoicePayments += -e.amount;
  }
  return { income, expenses, invoicePayments };
}
