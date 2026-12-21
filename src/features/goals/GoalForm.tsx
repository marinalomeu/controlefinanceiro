import { useState, type FormEvent } from 'react';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useFinanceMutation } from '../../lib/queries';
import type { Environment, GoalProgress, Wish } from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';

interface Props {
  environment: Environment;
  /** Meta em edição: só título e valor-alvo mudam. */
  editing?: GoalProgress;
  /** Desejo a converter em meta. */
  fromWish?: Wish;
  onClose: () => void;
}

export function GoalForm({ environment, editing, fromWish, onClose }: Props) {
  const accounts = useAccounts();
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(editing?.title ?? fromWish?.title ?? '');
  const initialTarget = editing?.target_amount ?? fromWish?.target_amount ?? null;
  const [target, setTarget] = useState(initialTarget ? formatAmountInput(initialTarget) : '');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const envAccounts = (accounts.data ?? []).filter(
    (a) => a.environment === environment && !a.archived_at,
  );

  const save = useFinanceMutation(async (cents: number) => {
    const name = title.trim();
    if (editing) {
      await api.updateGoal(editing.goal_id, { title: name, target_amount: cents });
    } else if (fromWish) {
      await api.convertWishToGoal({
        wishId: fromWish.id,
        goalId: id,
        title: name,
        target: cents,
        accountId: accountId || null,
      });
    } else {
      await api.createGoal({
        id,
        environment,
        title: name,
        target_amount: cents,
        account_id: accountId || null,
      });
    }
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('Informe o nome da meta.');
    const cents = parseBRL(target);
    if (cents === null || cents <= 0) return setError('Informe o valor-alvo.');
    setError(null);
    try {
      await save.mutateAsync(cents);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  const heading = editing ? 'Editar meta' : fromWish ? 'Transformar desejo em meta' : 'Nova meta';
  return (
    <Modal title={heading} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Nome da meta">
          {(fid) => (
            <input
              id={fid}
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Field label="Valor-alvo (R$)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="0,00"
            />
          )}
        </Field>
        {!editing && (
          <>
            <Field label="Onde fica o dinheiro">
              {(fid) => (
                <select id={fid} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">Sem conta (acompanhamento virtual)</option>
                  {envAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      Reserva em {a.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <p className="muted small">
              {accountId
                ? 'Aportes saem do disponível da conta e ficam reservados nela.'
                : 'Sem conta, a meta só acompanha o progresso e não altera saldos.'}{' '}
              A conta não pode ser trocada depois.
            </p>
          </>
        )}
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
            Salvar meta
          </button>
        </div>
      </form>
    </Modal>
  );
}
