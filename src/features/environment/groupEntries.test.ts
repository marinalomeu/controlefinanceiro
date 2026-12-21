import type { ExpenseEntry, LedgerEntry } from '../../lib/types';
import { groupEntries, summarize, toMonthItems } from './groupEntries';

const base: Omit<LedgerEntry, 'source' | 'amount' | 'payment_method' | 'source_id'> = {
  account_id: 'a',
  environment: 'PF',
  entry_date: '2026-12-01',
  description: 'x',
  category_id: null,
  counterpart_account_id: null,
};

const ledger: LedgerEntry[] = [
  { ...base, source_id: '0', source: 'saldo_inicial', amount: 999, payment_method: null },
  { ...base, source_id: '1', source: 'despesa', amount: -5000, payment_method: 'pix' },
  { ...base, source_id: '2', source: 'receita', amount: 100000, payment_method: null },
  { ...base, source_id: '3', source: 'despesa', amount: -2550, payment_method: 'debito' },
  { ...base, source_id: '4', source: 'despesa', amount: -1000, payment_method: 'pix' },
  { ...base, source_id: '5', source: 'transferencia_entrada', amount: 50000, payment_method: null },
  { ...base, source_id: '6', source: 'ajuste', amount: -300, payment_method: null },
  { ...base, source_id: '7', source: 'pagamento_fatura', amount: -15000, payment_method: null },
];

const expenses: ExpenseEntry[] = [
  {
    environment: 'PF',
    entry_date: '2026-12-02',
    source: 'despesa',
    source_id: '1',
    amount: 5000,
    description: 'x',
    category_id: 'c',
    payment_method: 'pix',
    account_id: 'a',
    card_id: null,
    installments: 1,
  },
  {
    environment: 'PF',
    entry_date: '2026-12-03',
    source: 'compra_cartao',
    source_id: 'p1',
    amount: 30000,
    description: 'Geladeira',
    category_id: 'c',
    payment_method: 'credito',
    account_id: null,
    card_id: 'k',
    installments: 10,
  },
];

const items = toMonthItems(ledger, expenses);

describe('toMonthItems', () => {
  it('junta caixa e compras no cartão sem duplicar despesas de conta nem saldo inicial', () => {
    expect(items).toHaveLength(8);
    expect(items.filter((i) => i.source_id === '1')).toHaveLength(1);
    expect(items.find((i) => i.source_id === 'p1')).toMatchObject({
      amount: -30000,
      payment_method: 'credito',
      installments: 10,
    });
  });
});

describe('groupEntries', () => {
  it('agrupa por receitas, forma de pagamento, faturas, transferências e ajustes, na ordem', () => {
    expect(groupEntries(items).map((g) => [g.label, g.total])).toEqual([
      ['Receitas', 100000],
      ['Pix', -6000],
      ['Débito', -2550],
      ['Crédito', -30000],
      ['Faturas pagas', -15000],
      ['Transferências', 50000],
      ['Ajustes de saldo', -300],
    ]);
  });
});

describe('summarize', () => {
  it('despesas por competência incluem cartão; pagamento de fatura e transferências não', () => {
    expect(summarize(items)).toEqual({ income: 100000, expenses: 38550, invoicePayments: 15000 });
  });
});
