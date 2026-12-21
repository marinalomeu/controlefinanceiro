import { useState, type FormEvent } from 'react';
import { todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import { addMonths } from '../../domain/period';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useCategories, useFinanceMutation } from '../../lib/queries';
import {
  PAYMENT_METHOD_LABEL,
  type Environment,
  type PaymentMethod,
  type RecurrenceFrequency,
  type Transaction,
  type TransactionKind,
} from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { categoryOptions } from '../categories/categoryOptions';

const METHODS: PaymentMethod[] = ['pix', 'debito', 'outros'];
type Repeat = 'nao' | RecurrenceFrequency;

interface Props {
  environment: Environment;
  /** Ocorrência em edição (prevista). */
  editing?: Transaction;
  defaultDate: string;
  onClose: () => void;
}

export function PlannedForm({ environment, editing, defaultDate, onClose }: Props) {
  const accounts = useAccounts();
  const categories = useCategories();
  const [id] = useState(() => editing?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<TransactionKind>(editing?.kind ?? 'despesa');
  const [amount, setAmount] = useState(
    editing?.planned_amount ? formatAmountInput(editing.planned_amount) : '',
  );
  const [estimate, setEstimate] = useState(editing?.is_estimate ?? false);
  const [description, setDescription] = useState(editing?.description ?? '');
  const [categoryId, setCategoryId] = useState(editing?.category_id ?? '');
  const [method, setMethod] = useState<PaymentMethod>(editing?.payment_method ?? 'pix');
  const [accountId, setAccountId] = useState(editing?.account_id ?? '');
  const [date, setDate] = useState(editing?.planned_date ?? defaultDate);
  const [repeat, setRepeat] = useState<Repeat>('nao');
  const [until, setUntil] = useState('');
  const [scope, setScope] = useState<'esta' | 'futuras'>('esta');
  const [error, setError] = useState<string | null>(null);
  const isRecurring = Boolean(editing?.recurrence_id);

  const envAccounts = (accounts.data ?? []).filter(
    (a) => a.environment === environment && (!a.archived_at || a.id === accountId),
  );
  const effectiveAccount = accountId || (envAccounts.length === 1 ? envAccounts[0]!.id : '');
  const catOptions = categoryOptions(categories.data ?? [], environment);

  const save = useFinanceMutation(async (cents: number) => {
    const isExpense = kind === 'despesa';
    const common = {
      account_id: effectiveAccount,
      category_id: isExpense ? categoryId : null,
      description: description.trim(),
      payment_method: isExpense ? method : null,
      is_estimate: estimate,
    };
    if (editing) {
      if (isRecurring && scope === 'futuras') {
        await api.updateRecurrenceFrom(editing.id, { ...common, amount: cents, start_date: date });
      } else {
        await api.updatePlanned(editing.id, {
          ...common,
          planned_amount: cents,
          planned_date: date,
        });
      }
      return;
    }
    if (repeat === 'nao') {
      await api.createPlanned({ id, kind, ...common, planned_amount: cents, planned_date: date });
    } else {
      await api.createRecurrence(
        {
          id,
          kind,
          ...common,
          amount: cents,
          frequency: repeat,
          start_date: date,
          end_date: until || null,
        },
        // Gera ao menos um ano à frente para aparecer no planejamento e na projeção.
        addMonths(date > todayInSaoPaulo() ? date : todayInSaoPaulo(), 12),
      );
    }
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseBRL(amount);
    if (cents === null || cents <= 0) return setError('Informe um valor válido.');
    if (!description.trim()) return setError('Informe a descrição.');
    if (kind === 'despesa' && !categoryId) return setError('Escolha a categoria.');
    if (!effectiveAccount) return setError('Escolha a conta.');
    if (!date) return setError('Informe a data.');
    if (until && until < date) return setError('O fim da recorrência deve ser depois do início.');
    try {
      await save.mutateAsync(cents);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title={editing ? 'Editar previsão' : 'Nova previsão'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        {!editing && (
          <div className="segmented" role="radiogroup" aria-label="Tipo">
            {(['despesa', 'receita'] as TransactionKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                className={kind === k ? 'active' : ''}
                onClick={() => setKind(k)}
              >
                {k === 'despesa' ? 'Despesa' : 'Receita'}
              </button>
            ))}
          </div>
        )}
        {isRecurring && (
          <div className="segmented small" role="radiogroup" aria-label="Aplicar a">
            {(
              [
                ['esta', 'Só esta'],
                ['futuras', 'Esta e as próximas'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={scope === value}
                className={scope === value ? 'active' : ''}
                onClick={() => setScope(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <Field label="Valor previsto (R$)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={estimate}
            onChange={(e) => setEstimate(e.target.checked)}
          />
          Valor estimado (varia a cada mês)
        </label>
        <Field label={kind === 'receita' ? 'Origem' : 'Descrição'}>
          {(fid) => (
            <input
              id={fid}
              value={description}
              maxLength={140}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
        {kind === 'despesa' && (
          <>
            <Field label="Categoria">
              {(fid) => (
                <select id={fid} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Selecione…</option>
                  {catOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <fieldset className="field">
              <legend>Forma de pagamento</legend>
              <div className="segmented small">
                {METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={method === m}
                    className={method === m ? 'active' : ''}
                    onClick={() => setMethod(m)}
                  >
                    {PAYMENT_METHOD_LABEL[m]}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        <Field label="Conta">
          {(fid) => (
            <select
              id={fid}
              value={effectiveAccount}
              onChange={(e) => setAccountId(e.target.value)}
            >
              <option value="">Selecione…</option>
              {envAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={repeat === 'nao' ? 'Data prevista' : 'Primeira data'}>
          {(fid) => (
            <input id={fid} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          )}
        </Field>
        {!editing && (
          <>
            <Field label="Repetir">
              {(fid) => (
                <select
                  id={fid}
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value as Repeat)}
                >
                  <option value="nao">Não repete</option>
                  <option value="mensal">Todo mês</option>
                  <option value="anual">Todo ano</option>
                </select>
              )}
            </Field>
            {repeat !== 'nao' && (
              <Field label="Até (opcional)">
                {(fid) => (
                  <input
                    id={fid}
                    type="date"
                    value={until}
                    min={date}
                    onChange={(e) => setUntil(e.target.value)}
                  />
                )}
              </Field>
            )}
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
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  );
}
