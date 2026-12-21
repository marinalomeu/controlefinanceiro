import type { LedgerEntry } from '../../lib/types';
import { groupEntries, summarize } from './groupEntries';

const base: Omit<LedgerEntry, 'source' | 'amount' | 'payment_method' | 'source_id'> = {
  account_id: 'a',
  environment: 'PF',
  entry_date: '2026-12-01',
  description: 'x',
  category_id: null,
  counterpart_account_id: null,
};

const entries: LedgerEntry[] = [
  { ...base, source_id: '1', source: 'despesa', amount: -5000, payment_method: 'pix' },
  { ...base, source_id: '2', source: 'receita', amount: 100000, payment_method: null },
  { ...base, source_id: '3', source: 'despesa', amount: -2550, payment_method: 'debito' },
  { ...base, source_id: '4', source: 'despesa', amount: -1000, payment_method: 'pix' },
  { ...base, source_id: '5', source: 'transferencia_entrada', amount: 50000, payment_method: null },
  { ...base, source_id: '6', source: 'ajuste', amount: -300, payment_method: null },
];

describe('groupEntries', () => {
  it('agrupa por receitas, forma de pagamento, transferências e ajustes, na ordem', () => {
    const groups = groupEntries(entries);
    expect(groups.map((g) => [g.label, g.total])).toEqual([
      ['Receitas', 100000],
      ['Pix', -6000],
      ['Débito', -2550],
      ['Transferências', 50000],
      ['Ajustes de saldo', -300],
    ]);
  });
});

describe('summarize', () => {
  it('não conta transferências nem ajustes como receita/despesa', () => {
    expect(summarize(entries)).toEqual({ income: 100000, expenses: 8550 });
  });
});
