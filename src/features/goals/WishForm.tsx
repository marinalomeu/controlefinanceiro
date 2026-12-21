import { useState, type FormEvent } from 'react';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useFinanceMutation } from '../../lib/queries';
import type { Environment, Wish } from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';

export function WishForm({
  environment,
  editing,
  onClose,
}: {
  environment: Environment;
  editing?: Wish;
  onClose: () => void;
}) {
  const [id] = useState(() => editing?.id ?? crypto.randomUUID());
  const [title, setTitle] = useState(editing?.title ?? '');
  const [value, setValue] = useState(
    editing?.target_amount ? formatAmountInput(editing.target_amount) : '',
  );
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async (cents: number | null) => {
    const data = { title: title.trim(), target_amount: cents, notes: notes.trim() || null };
    if (editing) await api.updateWish(editing.id, data);
    else await api.createWish({ id, environment, ...data });
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('Informe o desejo.');
    let cents: number | null = null;
    if (value.trim()) {
      cents = parseBRL(value);
      if (cents === null || cents <= 0) return setError('Valor inválido (ou deixe vazio).');
    }
    setError(null);
    try {
      await save.mutateAsync(cents);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title={editing ? 'Editar desejo' : 'Novo desejo'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Desejo">
          {(fid) => (
            <input
              id={fid}
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Field label="Valor aproximado (opcional)">
          {(fid) => (
            <input
              id={fid}
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="0,00"
            />
          )}
        </Field>
        <Field label="Notas (opcional)">
          {(fid) => (
            <textarea
              id={fid}
              value={notes}
              maxLength={500}
              rows={3}
              onChange={(e) => setNotes(e.target.value)}
            />
          )}
        </Field>
        <p className="muted small">Desejos não afetam saldos nem projeções.</p>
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
            Salvar desejo
          </button>
        </div>
      </form>
    </Modal>
  );
}
