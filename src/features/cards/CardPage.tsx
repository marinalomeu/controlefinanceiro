import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import {
  useAccounts,
  useCards,
  useCategories,
  useFinanceMutation,
  useInstallments,
  useInvoices,
} from '../../lib/queries';
import { INVOICE_STATUS_LABEL, type Card, type InvoiceSummary } from '../../lib/types';
import { Field } from '../../ui/Field';
import { ConfirmDialog, Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { categoryLabel } from '../categories/categoryOptions';
import { useOpenEntry } from '../entries/EntryContext';
import { invoiceTitle } from './invoiceLabels';

export function CardPage() {
  const { id = '' } = useParams();
  const cards = useCards();
  const invoices = useInvoices({ cardId: id });
  const openEntry = useOpenEntry();

  if (cards.isPending) return <Loading />;
  if (cards.isError) return <ErrorState error={cards.error} onRetry={cards.refetch} />;
  const card = cards.data.find((c) => c.id === id);
  if (!card) return <EmptyState title="Cartão não encontrado" />;

  const visible = (invoices.data ?? []).filter(
    (i) => i.items > 0 || i.payment_id || i.status === 'aberta',
  );

  return (
    <div className="page">
      <Link to={`/${card.environment.toLowerCase()}`} className="back-link">
        ‹ {card.environment}
      </Link>
      <div className="page-header">
        <div>
          <span className="account-bank">Cartão · {card.bank}</span>
          <h1>
            {card.name}
            {card.archived_at && <span className="badge">Arquivado</span>}
          </h1>
          <p className="muted small">
            Fecha dia {card.closing_day} · vence dia {card.due_day}
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() =>
            openEntry({ environment: card.environment, mode: 'despesa', cardId: card.id })
          }
        >
          Nova compra
        </button>
      </div>

      {invoices.isPending ? (
        <Loading />
      ) : invoices.isError ? (
        <ErrorState error={invoices.error} onRetry={invoices.refetch} />
      ) : visible.length === 0 ? (
        <EmptyState title="Nenhuma fatura ainda" />
      ) : (
        <section aria-label="Faturas" className="invoice-list">
          {visible.map((invoice) => (
            <InvoiceItem key={invoice.invoice_id} card={card} invoice={invoice} />
          ))}
        </section>
      )}
    </div>
  );
}

function InvoiceItem({ card, invoice }: { card: Card; invoice: InvoiceSummary }) {
  const [expanded, setExpanded] = useState(invoice.status !== 'paga');
  const [paying, setPaying] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const installments = useInstallments(invoice.invoice_id, expanded);
  const categories = useCategories();
  const accounts = useAccounts();
  const openEntry = useOpenEntry();
  const undo = useFinanceMutation(() => api.undoPayment(invoice.payment_id!));
  const difference = invoice.paid_amount !== null ? invoice.total_amount - invoice.paid_amount : 0;
  const payingAccount = accounts.data?.find((a) => a.id === invoice.payment_account_id);

  return (
    <details
      className={`card invoice status-${invoice.status}`}
      open={expanded}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        <span className="entry-main">
          <span className="invoice-title">{invoiceTitle(invoice)}</span>
          <span className="muted small">
            fecha {formatDateBR(invoice.closing_date)} · vence {formatDateBR(invoice.due_date)}
          </span>
        </span>
        <span className={`badge status-badge ${invoice.status}`}>
          {INVOICE_STATUS_LABEL[invoice.status]}
        </span>
        <Money value={invoice.total_amount} className="invoice-total" />
      </summary>

      {installments.isPending ? (
        <Loading />
      ) : installments.isError ? (
        <ErrorState error={installments.error} onRetry={installments.refetch} />
      ) : installments.data.length === 0 ? (
        <p className="muted">Sem compras nesta fatura.</p>
      ) : (
        <ul className="entry-list">
          {installments.data.map((i) => (
            <li key={`${i.purchase_id}-${i.number}`}>
              <button
                type="button"
                className="entry-row"
                onClick={() => openEntry({ edit: { kind: 'purchase', id: i.purchase_id } })}
              >
                <span className="entry-date">{formatDateBR(i.purchase_date).slice(0, 5)}</span>
                <span className="entry-main">
                  <span>
                    {i.description}
                    {i.installments > 1 && (
                      <span className="muted">
                        {' '}
                        ({i.number}/{i.installments})
                      </span>
                    )}
                  </span>
                  <span className="muted small">
                    {categoryLabel(categories.data ?? [], i.category_id)}
                  </span>
                </span>
                <Money value={i.amount} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="invoice-footer">
        {invoice.payment_id ? (
          <>
            <p>
              Paga em {formatDateBR(invoice.payment_date!)}: <Money value={invoice.paid_amount!} />
              {payingAccount && <span className="muted"> · {payingAccount.name}</span>}
            </p>
            {difference !== 0 && (
              <p className="warn-text" role="status">
                Diferença entre compras e valor pago: <Money value={difference} signed />. Lance a
                compra que falta ou ajuste o valor pago.
              </p>
            )}
            <div className="row-actions">
              <button type="button" className="link-button" onClick={() => setPaying(true)}>
                Ajustar pagamento
              </button>
              <button
                type="button"
                className="link-button danger"
                onClick={() => {
                  undo.reset();
                  setUndoing(true);
                }}
              >
                Desfazer pagamento
              </button>
            </div>
          </>
        ) : (
          invoice.total_amount > 0 && (
            <button type="button" className="button primary" onClick={() => setPaying(true)}>
              Pagar fatura
            </button>
          )
        )}
      </div>

      {paying && <PaymentDialog card={card} invoice={invoice} onClose={() => setPaying(false)} />}
      {undoing && (
        <ConfirmDialog
          title="Desfazer pagamento"
          message="O valor volta para a conta e a fatura fica em aberto. O registro fica na auditoria."
          confirmLabel="Desfazer"
          pending={undo.isPending}
          error={undo.error ? toUserMessage(undo.error) : null}
          onCancel={() => setUndoing(false)}
          onConfirm={() => undo.mutate(undefined, { onSuccess: () => setUndoing(false) })}
        />
      )}
    </details>
  );
}

function PaymentDialog({
  card,
  invoice,
  onClose,
}: {
  card: Card;
  invoice: InvoiceSummary;
  onClose: () => void;
}) {
  const accounts = useAccounts();
  const editing = Boolean(invoice.payment_id);
  const [id] = useState(() => invoice.payment_id ?? crypto.randomUUID());
  const [accountId, setAccountId] = useState(invoice.payment_account_id ?? '');
  const [amount, setAmount] = useState(
    formatAmountInput(invoice.paid_amount ?? invoice.total_amount),
  );
  const [date, setDate] = useState(invoice.payment_date ?? todayInSaoPaulo());
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async (input: { accountId: string; cents: number }) => {
    const data = { account_id: input.accountId, amount: input.cents, payment_date: date };
    if (editing) await api.updatePayment(id, data);
    else await api.payInvoice({ id, invoice_id: invoice.invoice_id, ...data });
  });

  if (accounts.isPending) return null;
  const choices = (accounts.data ?? []).filter(
    (a) => a.environment === card.environment && (!a.archived_at || a.id === accountId),
  );
  const effectiveAccount = accountId || (choices.length === 1 ? choices[0]!.id : '');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseBRL(amount);
    if (cents === null || cents <= 0) return setError('Informe o valor pago.');
    if (!effectiveAccount) return setError('Escolha a conta.');
    if (date > todayInSaoPaulo()) return setError('A data não pode ser futura.');
    try {
      await save.mutateAsync({ accountId: effectiveAccount, cents });
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal
      title={editing ? 'Ajustar pagamento' : `Pagar ${invoiceTitle(invoice).toLowerCase()}`}
      onClose={onClose}
    >
      <form className="form" onSubmit={submit} noValidate>
        <p className="muted">
          Total das compras: <Money value={invoice.total_amount} />. Informe o valor efetivamente
          pago; ele sai da conta escolhida e não conta como despesa (as compras já contam).
        </p>
        <Field label="Conta">
          {(fid) => (
            <select
              id={fid}
              value={effectiveAccount}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value="">Selecione…</option>
              {choices.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {choices.length === 0 && (
          <p className="muted small">
            Cadastre uma conta {card.environment}. Para pagar com conta de outro ambiente, faça
            antes uma transferência.
          </p>
        )}
        <Field label="Valor pago (R$)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Data do pagamento">
          {(fid) => (
            <input
              id={fid}
              type="date"
              value={date}
              max={todayInSaoPaulo()}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={save.isPending}>
            {editing ? 'Salvar' : 'Confirmar pagamento'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
