import { useState, type FormEvent } from 'react';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useCards, useFinanceMutation } from '../../lib/queries';
import type { Card, Environment } from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { BANK_PRESETS } from '../accounts/bankPresets';

export function CardsSettings({ environment }: { environment: Environment }) {
  const cards = useCards();
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  const archive = useFinanceMutation((c: Card) =>
    api.updateCard(c.id, { archived_at: c.archived_at ? null : new Date().toISOString() }),
  );

  if (cards.isPending) return <Loading />;
  if (cards.isError) return <ErrorState error={cards.error} onRetry={cards.refetch} />;
  const list = cards.data
    .filter((c) => c.environment === environment)
    .sort((a, b) => Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at)));

  return (
    <section aria-labelledby="cartoes-title">
      <div className="section-header">
        <h2 id="cartoes-title">Cartões {environment}</h2>
        <button type="button" className="button primary" onClick={() => setEditing('new')}>
          Novo cartão
        </button>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Nenhum cartão neste ambiente" />
      ) : (
        <ul className="settings-list">
          {list.map((c) => (
            <li key={c.id} className="card settings-item" style={{ borderLeftColor: c.color }}>
              <span className="entry-main">
                <span>
                  {c.name} {c.archived_at && <span className="badge">Arquivado</span>}
                </span>
                <span className="muted small">
                  {c.bank} · fecha dia {c.closing_day} · vence dia {c.due_day}
                </span>
              </span>
              <span className="row-actions">
                <button type="button" className="link-button" onClick={() => setEditing(c)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="link-button"
                  disabled={archive.isPending}
                  onClick={() => archive.mutate(c)}
                >
                  {c.archived_at ? 'Reativar' : 'Arquivar'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {archive.isError && (
        <p role="alert" className="error-text">
          {toUserMessage(archive.error)}
        </p>
      )}
      {editing && (
        <CardDialog
          environment={environment}
          card={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

function CardDialog({
  environment,
  card,
  onClose,
}: {
  environment: Environment;
  card: Card | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(card?.name ?? '');
  const [bank, setBank] = useState(card?.bank ?? 'Nubank');
  const [color, setColor] = useState(card?.color ?? '#820ad1');
  const [closingDay, setClosingDay] = useState(card?.closing_day ?? 1);
  const [dueDay, setDueDay] = useState(card?.due_day ?? 10);
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async () => {
    const input = {
      name: name.trim(),
      bank: bank.trim(),
      color,
      closing_day: closingDay,
      due_day: dueDay,
    };
    if (card) await api.updateCard(card.id, input);
    else await api.createCard({ environment, ...input });
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('Informe o nome do cartão.');
    if (!bank.trim()) return setError('Informe o banco.');
    try {
      await save.mutateAsync(undefined);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title={card ? 'Editar cartão' : `Novo cartão ${environment}`} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Nome do cartão">
          {(id) => (
            <input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Banco">
          {(id) => (
            <input
              id={id}
              list="bank-presets"
              value={bank}
              maxLength={60}
              onChange={(e) => {
                setBank(e.target.value);
                const preset = BANK_PRESETS.find((p) => p.bank === e.target.value);
                if (preset) setColor(preset.color);
              }}
            />
          )}
        </Field>
        <datalist id="bank-presets">
          {BANK_PRESETS.map((p) => (
            <option key={p.bank} value={p.bank} />
          ))}
        </datalist>
        <Field label="Cor">
          {(id) => (
            <input id={id} type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          )}
        </Field>
        <div className="field-row">
          <Field label="Dia do fechamento">
            {(id) => (
              <select
                id={id}
                value={closingDay}
                onChange={(e) => setClosingDay(Number(e.target.value))}
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Dia do vencimento">
            {(id) => (
              <select id={id} value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <p className="muted small">
          Compras a partir do dia do fechamento entram na fatura seguinte. Em meses mais curtos,
          vale o último dia do mês.
          {card && ' Alterar os dias vale para faturas ainda não criadas.'}
        </p>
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
