import { formatBRL, type Cents } from '../domain/money';
import { useHideValues } from './hideValuesContext';

interface MoneyProps {
  value: Cents;
  /** Exibe sinal e cor para entradas (+) e saídas (−). */
  signed?: boolean;
  className?: string;
}

export function Money({ value, signed = false, className = '' }: MoneyProps) {
  const { hidden } = useHideValues();
  if (hidden) {
    return (
      <span className={`money hidden-value ${className}`.trim()} aria-label="valor oculto">
        R$ ••••
      </span>
    );
  }
  const tone = signed ? (value > 0 ? 'positive' : value < 0 ? 'negative' : '') : '';
  const text = signed && value > 0 ? `+${formatBRL(value)}` : formatBRL(value);
  return <span className={`money ${tone} ${className}`.trim()}>{text}</span>;
}
