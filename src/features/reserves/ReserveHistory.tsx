import { useState } from 'react';
import { formatDateBR } from '../../domain/dates';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useFinanceMutation, useReserveMovements } from '../../lib/queries';
import { RESERVE_KIND_LABEL, type ReserveMovement } from '../../lib/types';
import { ConfirmDialog } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { ErrorState, Loading } from '../../ui/states';
import { ReserveDialog } from './ReserveDialog';

/** Histórico de movimentos de reserva de uma conta ou meta, com edição e exclusão. */
export function ReserveHistory({
  filter,
  goalNames,
  virtual = false,
}: {
  filter: { accountId: string } | { goalId: string };
  goalNames?: Map<string, string>;
  virtual?: boolean;
}) {
  const movements = useReserveMovements(filter);
  const [editing, setEditing] = useState<ReserveMovement | null>(null);
  const [deleting, setDeleting] = useState<ReserveMovement | null>(null);
  const remove = useFinanceMutation((m: ReserveMovement) => api.deleteReserveMovement(m.id));

  if (movements.isPending) return <Loading />;
  if (movements.isError) return <ErrorState error={movements.error} onRetry={movements.refetch} />;
  if (movements.data.length === 0) return <p className="muted">Nenhum movimento de reserva.</p>;

  return (
    <>
      <ul className="entry-list">
        {movements.data.map((m) => {
          const sign = m.kind === 'retirar' ? -1 : 1;
          const goal = m.goal_id ? goalNames?.get(m.goal_id) : undefined;
          return (
            <li key={m.id} className="statement-row">
              <span className="entry-date">{formatDateBR(m.movement_date).slice(0, 5)}</span>
              <span className="entry-main">
                <span>{RESERVE_KIND_LABEL[m.kind]}</span>
                <span className="muted small">
                  {[goal ? `Meta ${goal}` : null, m.reason].filter(Boolean).join(' · ') ||
                    formatDateBR(m.movement_date)}
                </span>
              </span>
              <Money value={sign * m.amount} signed />
              <span className="row-actions">
                <button type="button" className="link-button" onClick={() => setEditing(m)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="link-button danger"
                  onClick={() => {
                    remove.reset();
                    setDeleting(m);
                  }}
                >
                  Excluir
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {editing && (
        <ReserveDialog
          title={`Editar: ${RESERVE_KIND_LABEL[editing.kind]}`}
          accountId={editing.account_id}
          goalId={editing.goal_id}
          virtual={virtual}
          editing={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Excluir movimento de reserva"
          message={`Excluir "${RESERVE_KIND_LABEL[deleting.kind]}" de ${formatDateBR(deleting.movement_date)}? Os saldos serão recalculados e o histórico fica na auditoria.`}
          confirmLabel="Excluir"
          pending={remove.isPending}
          error={remove.error ? toUserMessage(remove.error) : null}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting, { onSuccess: () => setDeleting(null) })}
        />
      )}
    </>
  );
}
