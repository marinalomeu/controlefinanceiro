// Valores monetários são sempre inteiros em centavos (BRL). Nunca usar ponto flutuante para cálculo.

export type Cents = number;

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function assertCents(value: number): asserts value is Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Valor em centavos inválido: ${value}`);
  }
}

export function formatBRL(cents: Cents): string {
  assertCents(cents);
  // Divisão apenas para exibição; o valor é exato até 2^53 centavos.
  return brl.format(cents / 100);
}

/**
 * Converte texto digitado (ex.: "1.234,56", "R$ 10", "0,5") em centavos.
 * Retorna null para entradas inválidas, negativas ou com mais de 2 casas decimais.
 */
export function parseBRL(input: string): Cents | null {
  const text = input.replace(/R\$/i, '').replace(/\s/g, '');
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const integerPart = (match[1] ?? '').replace(/\./g, '');
  const decimalPart = (match[2] ?? '').padEnd(2, '0');
  const cents = Number(integerPart) * 100 + Number(decimalPart);
  return Number.isSafeInteger(cents) ? cents : null;
}

/**
 * Divide um total em n parcelas com soma exata. Os centavos restantes vão para as primeiras parcelas.
 * Ex.: 10000 em 3 → [3334, 3333, 3333].
 */
export function splitCents(total: Cents, parts: number): Cents[] {
  assertCents(total);
  if (total <= 0) throw new RangeError('O total deve ser positivo');
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError('Número de parcelas inválido');
  if (parts > total) throw new RangeError('Parcelas não podem ser menores que 1 centavo');
  const base = Math.floor(total / parts);
  const remainder = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** Valor para preencher campos de edição, sem símbolo: 123456 → "1.234,56". */
export function formatAmountInput(cents: Cents): string {
  assertCents(cents);
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(cents) / 100);
}
