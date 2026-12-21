import { formatDateBR, todayInSaoPaulo } from './dates';

describe('todayInSaoPaulo', () => {
  it('usa a data civil de São Paulo, não a UTC', () => {
    // 02:30 UTC de 1º de janeiro ainda é 31 de dezembro em São Paulo (UTC-3).
    expect(todayInSaoPaulo(new Date('2027-01-01T02:30:00Z'))).toBe('2026-12-31');
    expect(todayInSaoPaulo(new Date('2027-01-01T03:30:00Z'))).toBe('2027-01-01');
  });
});

describe('formatDateBR', () => {
  it('formata como dd/mm/aaaa', () => {
    expect(formatDateBR('2026-02-05')).toBe('05/02/2026');
  });
  it('rejeita formato inválido', () => {
    expect(() => formatDateBR('05/02/2026')).toThrow(RangeError);
  });
});
