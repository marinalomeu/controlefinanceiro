import { formatAmountInput, formatBRL, parseBRL, splitCents } from './money';

describe('formatBRL', () => {
  it('formata centavos em reais', () => {
    expect(formatBRL(123456)).toBe('R$\u00a01.234,56');
    expect(formatBRL(5)).toBe('R$\u00a00,05');
    expect(formatBRL(-2000)).toBe('-R$\u00a020,00');
  });
  it('rejeita valores não inteiros', () => {
    expect(() => formatBRL(1.5)).toThrow(RangeError);
  });
});

describe('parseBRL', () => {
  it.each([
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['R$ 10', 1000],
    ['0,5', 50],
    ['0,05', 5],
    ['7.500', 750000],
    [' 200 ', 20000],
  ])('%s → %i', (input, expected) => {
    expect(parseBRL(input)).toBe(expected);
  });

  it.each(['', 'abc', '-10', '1,234', '12.34', '1.23,00', '10,', ',5', '1e3'])(
    'rejeita %s',
    (input) => {
      expect(parseBRL(input)).toBeNull();
    },
  );
});

describe('splitCents', () => {
  it('soma exatamente o total, resto nas primeiras parcelas', () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitCents(15000, 2)).toEqual([7500, 7500]);
    expect(splitCents(101, 4)).toEqual([26, 25, 25, 25]);
  });
  it('preserva a soma para vários casos', () => {
    for (const total of [1, 99, 100, 12345, 999999]) {
      for (let n = 1; n <= Math.min(24, total); n++) {
        const parts = splitCents(total, n);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
      }
    }
  });
  it('rejeita entradas inválidas', () => {
    expect(() => splitCents(0, 1)).toThrow();
    expect(() => splitCents(100, 0)).toThrow();
    expect(() => splitCents(2, 3)).toThrow();
  });
});

describe('formatAmountInput', () => {
  it('gera texto aceito por parseBRL (ida e volta)', () => {
    for (const v of [1, 50, 123456, 750000, 99999999]) {
      expect(parseBRL(formatAmountInput(v))).toBe(v);
    }
  });
});
