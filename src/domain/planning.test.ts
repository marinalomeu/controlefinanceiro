import { budgetPercent, displayStatus } from './planning';

describe('displayStatus', () => {
  it('previsto com data passada é atrasado', () => {
    expect(displayStatus({ status: 'previsto', planned_date: '2026-12-20' }, '2026-12-21')).toBe(
      'atrasado',
    );
    expect(displayStatus({ status: 'previsto', planned_date: '2026-12-21' }, '2026-12-21')).toBe(
      'previsto',
    );
    expect(displayStatus({ status: 'realizado', planned_date: '2026-01-01' }, '2026-12-21')).toBe(
      'realizado',
    );
  });
});

describe('budgetPercent', () => {
  it('calcula em inteiros', () => {
    expect(budgetPercent(4000, 5000)).toBe(80);
    expect(budgetPercent(5001, 5000)).toBe(100);
    expect(budgetPercent(1, null)).toBeNull();
  });
});
