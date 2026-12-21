import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ICONS, LineIcon } from '../../ui/BrandMark';
import { formatDateBR } from '../../domain/dates';
import type { Card, InvoiceSummary } from '../../lib/types';
import { Money } from '../../ui/Money';
import { currentInvoices } from './invoiceLabels';

export function CardTile({ card, invoices }: { card: Card; invoices: InvoiceSummary[] }) {
  const { open, toPay } = currentInvoices(invoices);
  return (
    <Link
      to={`/cartao/${card.id}`}
      className="card account-card"
      style={{ '--accent': card.color } as CSSProperties}
    >
      <span className="account-head">
        <span className="bank-mark" aria-hidden="true">
          <LineIcon d={ICONS.card} size={18} />
        </span>
        <span className="account-bank">Cartão · {card.bank}</span>
      </span>
      <span className="account-name">{card.name}</span>
      <Money value={open?.total_amount ?? 0} className="account-balance" />
      <span className="muted small">
        fatura aberta{open ? ` · fecha ${formatDateBR(open.closing_date).slice(0, 5)}` : ''}
      </span>
      {toPay && (
        <span className={`small ${toPay.status === 'vencida' ? 'error-text' : ''}`}>
          {toPay.status === 'vencida' ? 'Vencida' : 'A pagar'}: <Money value={toPay.total_amount} />{' '}
          · vence {formatDateBR(toPay.due_date).slice(0, 5)}
        </span>
      )}
    </Link>
  );
}
