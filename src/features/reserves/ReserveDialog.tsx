import { useState, type FormEvent } from 'react';
import { todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useFinanceMutation } from '../../lib/queries';
import { RESERVE_KIND_LABEL, type ReserveKind, type ReserveMovement } from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';

const HINT: Record<ReserveKind, string> = {
  guardar: 'Sai do disponível e vai para o reservado. O total da conta não muda.',
  retirar: 'Volta do reservado para o disponível. O total da conta não muda.',
  rendimento: 'Rendimento informado manualmente: aumenta o reservado e o total.',
};

const VIRTUAL_HINT =
  'Meta sem conta vinculada: só registra o progresso, não mexe em saldo bancário.';

interface Props {
  title: string;
  accountId: string | null;
  goalId: string | null;
  /** Meta sem conta: acompanhamento virtual. */
  virtual?: boolean;
  initialKind?: ReserveKind;
  editing?: ReserveMovement;
  /** Valores para orientar (não substituem a validação do banco). */
  available?: number;
  reserved?: number;
  onClose: () => void;
}

/** Guardar, retirar ou registrar rendimento (novo movimento ou edição de valor/data/motivo). */
export function ReserveDialog(props: Props) {
  const { editing } = props;
  const today = todayInSaoPaulo();
  const [id] = useState(() => editing?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<ReserveKind>(editing?.kind ?? props.initialKind ?? 'guardar');
  const [amount, setAmount] = useState(editing ? formatAmountInput(editing.amount) : '');
  const [date, setDate] = useState(editing?.movement_date ?? today);
  const [reason, setReason] = useState(editing?.reason ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async (cents: number) => {
    const text = reason.trim() || null;
    if (editing) {
      await api.updateReserveMovement(editing.id, {
        amount: cents,
        movement_date: date,
        reason: text,
      });
    } else {
      await api.createReserveMovement({
        id,
        account_id: props.accountId,
        goal_id: props.goalId,
        kind,
        amount: cents,
        movement_date: date,
        reason: text,
      });
    }
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseBRL(amount);
    if (cents === null || cents <= 0) return setError('Informe um valor válido.');
    if (!date) return setError('Informe a data.');
    if (date > today) return setError('A data não pode ser futura.');
    setError(null);
    try {
      await save.mutateAsync(cents);
      props.onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title={props.title} onClose={props.onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {!editing && (
          <div className="segmented" role="radiogroup" aria-label="Movimento">
            {(Object.keys(RESERVE_KIND_LABEL) as ReserveKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                className={kind === k ? 'active' : ''}
                onClick={() => setKind(k)}
              >
                {RESERVE_KIND_LABEL[k]}
              </button>
            ))}
          </div>
        )}
        <p className="muted small">{props.virtual ? VIRTUAL_HINT : HINT[kind]}</p>
        {!props.virtual && kind === 'guardar' && props.available !== undefined && (
          <p className="muted small">
            Disponível: <Money value={props.available} />
          </p>
        )}
        {kind === 'retirar' && props.reserved !== undefined && (
          <p className="muted small">
            Guardado: <Money value={props.reserved} />
          </p>
        )}
        <Field label="Valor (R$)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
            />
          )}
        </Field>
        <Field label="Data">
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
        <Field label="Motivo (opcional)">
          {(fid) => (
            <input
              id={fid}
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button ghost" onClick={props.onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={save.isPending}>
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  );
}
