import type { Cents } from '../../domain/money';
import { PAYMENT_METHOD_LABEL, type LedgerEntry } from '../../lib/types';

export interface EntryGroup {
  key: string;
  label: string;
  total: Cents;
  entries: LedgerEntry[];
}

const ORDER = ['receitas', 'pix', 'debito', 'credito', 'outros', 'transferencias', 'ajustes'];

function groupKey(e: LedgerEntry): { key: string; label: string } {
  if (e.source === 'receita') return { key: 'receitas', label: 'Receitas' };
  if (e.source === 'despesa' && e.payment_method) {
    return { key: e.payment_method, label: PAYMENT_METHOD_LABEL[e.payment_method] };
  }
  if (e.source === 'transferencia_entrada' || e.source === 'transferencia_saida') {
    return { key: 'transferencias', label: 'Transferências' };
  }
  return { key: 'ajustes', label: 'Ajustes de saldo' };
}

/** Agrupa movimentos por receitas, forma de pagamento das despesas, transferências e ajustes. */
export function groupEntries(entries: LedgerEntry[]): EntryGroup[] {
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

/** Totais do período. Transferências e ajustes não são receita nem despesa. */
export function summarize(entries: LedgerEntry[]): { income: Cents; expenses: Cents } {
  let income = 0;
  let expenses = 0;
  for (const e of entries) {
    if (e.source === 'receita') income += e.amount;
    if (e.source === 'despesa') expenses += -e.amount;
  }
  return { income, expenses };
}
