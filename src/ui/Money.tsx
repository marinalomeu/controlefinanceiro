import { formatBRL, type Cents } from '../domain/money';

interface MoneyProps {
  value: Cents;
  /** Exibe sinal e cor para entradas (+) e saídas (−). */
  signed?: boolean;
  className?: string;
}

export function Money({ value, signed = false, className = '' }: MoneyProps) {
  const tone = signed ? (value > 0 ? 'positive' : value < 0 ? 'negative' : '') : '';
  const text = signed && value > 0 ? `+${formatBRL(value)}` : formatBRL(value);
  return <span className={`money ${tone} ${className}`.trim()}>{text}</span>;
}
