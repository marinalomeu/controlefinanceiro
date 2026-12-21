import { addMonths, formatPeriod, monthRange, periodFor, shiftPeriod } from './period';

describe('períodos', () => {
  it('mês cobre do dia 1 ao último dia, inclusive fevereiro e bissexto', () => {
    expect(monthRange('2027-02-15')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthRange('2028-02-03')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12-21')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('addMonths ajusta para o último dia em meses curtos', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 2)).toBe('2027-02-15');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
  });

  it('semana vai de segunda a domingo', () => {
    // 21/12/2026 é segunda-feira; 27/12/2026 é domingo.
    expect(periodFor('semana', '2026-12-23')).toMatchObject({
      from: '2026-12-21',
      to: '2026-12-27',
    });
    expect(periodFor('semana', '2026-12-27')).toMatchObject({ from: '2026-12-21' });
  });

  it('navega entre períodos', () => {
    expect(shiftPeriod(periodFor('mes', '2026-12-10'), 1)).toMatchObject({
      from: '2027-01-01',
      to: '2027-01-31',
    });
    expect(shiftPeriod(periodFor('dia', '2026-12-31'), 1)).toMatchObject({ from: '2027-01-01' });
    expect(shiftPeriod(periodFor('semana', '2026-12-23'), -1)).toMatchObject({
      from: '2026-12-14',
    });
  });

  it('formata períodos em português', () => {
    expect(formatPeriod(periodFor('mes', '2027-02-10'))).toBe('Fevereiro de 2027');
    expect(formatPeriod(periodFor('dia', '2027-02-10'))).toBe('10/02/2027');
  });
});
