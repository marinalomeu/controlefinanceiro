import { useState, type FormEvent } from 'react';
import { todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useFinanceMutation } from '../../lib/queries';
import type { Transaction } from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';

/** Confirma uma previsão com valor e data reais; a previsão original é preservada. */
export function ConfirmPlannedDialog({
  item,
  onClose,
}: {
  item: Transaction;
  onClose: () => void;
}) {
  const today = todayInSaoPaulo();
  const accounts = useAccounts();
  const [amount, setAmount] = useState(formatAmountInput(item.planned_amount ?? 0));
  const [date, setDate] = useState(
    item.planned_date && item.planned_date < today ? item.planned_date : today,
  );
  const [accountId, setAccountId] = useState(item.account_id);
  const [error, setError] = useState<string | null>(null);
  const confirm = useFinanceMutation((cents: number) =>
    api.confirmPlanned(item.id, { account_id: accountId, actual_amount: cents, actual_date: date }),
  );
  const choices = (accounts.data ?? []).filter(
    (a) => a.environment === item.environment && (!a.archived_at || a.id === accountId),
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseBRL(amount);
    if (cents === null || cents <= 0) return setError('Informe o valor real.');
    if (date > today) return setError('A data real não pode ser futura.');
    try {
      await confirm.mutateAsync(cents);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal
      title={`Confirmar ${item.kind === 'receita' ? 'recebimento' : 'pagamento'}`}
      onClose={onClose}
    >
      <form className="form" onSubmit={submit} noValidate>
        <p className="muted">
          {item.description} · previsto <Money value={item.planned_amount ?? 0} />
          {item.is_estimate && ' (estimado)'}. A previsão fica registrada.
        </p>
        <Field label="Valor real (R$)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Data real">
          {(fid) => (
            <input
              id={fid}
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </Field>
        <Field label="Conta">
          {(fid) => (
            <select id={fid} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {choices.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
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
          <button type="submit" className="button primary" disabled={confirm.isPending}>
            Confirmar
          </button>
        </div>
      </form>
    </Modal>
  );
}
