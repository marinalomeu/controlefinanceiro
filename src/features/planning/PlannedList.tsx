import { useState } from 'react';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { displayStatus } from '../../domain/planning';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useCategories, useFinanceMutation } from '../../lib/queries';
import { STATUS_LABEL, type Transaction } from '../../lib/types';
import { ConfirmDialog } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { categoryLabel } from '../categories/categoryOptions';
import { ConfirmPlannedDialog } from './ConfirmPlannedDialog';
import { PlannedForm } from './PlannedForm';

type Action = {
  type: 'confirm' | 'edit' | 'delete' | 'cancel' | 'reopen' | 'unconfirm';
  item: Transaction;
} | null;

/** Lista de previsões com ações de confirmar, editar, cancelar, reativar e excluir. */
export function PlannedList({ items }: { items: Transaction[] }) {
  const today = todayInSaoPaulo();
  const categories = useCategories();
  const accounts = useAccounts();
  const [action, setAction] = useState<Action>(null);
  const names = new Map((accounts.data ?? []).map((a) => [a.id, a.name] as const));
  const run = useFinanceMutation(async (a: NonNullable<Action>) => {
    if (a.type === 'delete') await api.deleteTransaction(a.item.id);
    if (a.type === 'cancel') await api.setPlannedStatus(a.item.id, 'cancelado');
    if (a.type === 'reopen' || a.type === 'unconfirm')
      await api.setPlannedStatus(a.item.id, 'previsto');
  });

  const close = () => setAction(null);
  const simple = action && ['delete', 'cancel', 'reopen', 'unconfirm'].includes(action.type);
  const messages: Record<string, [string, string, string]> = {
    delete: [
      'Excluir previsão',
      'A previsão sai do planejamento. Fica registrada na auditoria.',
      'Excluir',
    ],
    cancel: [
      'Cancelar previsão',
      'A previsão fica no histórico como cancelada e sai da projeção.',
      'Cancelar previsão',
    ],
    reopen: ['Reativar previsão', 'A previsão volta a contar na projeção.', 'Reativar'],
    unconfirm: [
      'Desfazer confirmação',
      'O valor real é removido e o saldo recalculado; a previsão continua.',
      'Desfazer',
    ],
  };

  return (
    <>
      <ul className="entry-list">
        {items.map((t) => {
          const status = displayStatus(t, today);
          const isExpense = t.kind === 'despesa';
          const value = t.status === 'realizado' ? (t.actual_amount ?? 0) : (t.planned_amount ?? 0);
          return (
            <li key={t.id} className={`statement-row planned-row status-${status}`}>
              <span className="entry-date">{formatDateBR(t.planned_date ?? '').slice(0, 5)}</span>
              <span className="entry-main">
                <span>
                  {t.description}
                  {t.recurrence_id && (
                    <span className="muted" title="Recorrente" aria-label="recorrente">
                      {' '}
                      ↻
                    </span>
                  )}
                </span>
                <span className="muted small">
                  {[categoryLabel(categories.data ?? [], t.category_id), names.get(t.account_id)]
                    .filter(Boolean)
                    .join(' · ')}
                  {t.is_estimate && ' · estimado'}
                </span>
              </span>
              <span className="entry-amounts">
                <Money value={isExpense ? -value : value} signed />
                {t.status === 'realizado' && t.actual_amount !== t.planned_amount && (
                  <span className="muted small">
                    previsto <Money value={t.planned_amount ?? 0} />
                  </span>
                )}
              </span>
              <span className={`badge status-badge ${status}`}>{STATUS_LABEL[status]}</span>
              <span className="row-actions">
                {t.status === 'previsto' && (
                  <>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setAction({ type: 'confirm', item: t })}
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setAction({ type: 'edit', item: t })}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setAction({ type: 'cancel', item: t })}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      className="link-button danger"
                      onClick={() => setAction({ type: 'delete', item: t })}
                    >
                      Excluir
                    </button>
                  </>
                )}
                {t.status === 'realizado' && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setAction({ type: 'unconfirm', item: t })}
                  >
                    Desfazer confirmação
                  </button>
                )}
                {t.status === 'cancelado' && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setAction({ type: 'reopen', item: t })}
                  >
                    Reativar
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {action?.type === 'confirm' && <ConfirmPlannedDialog item={action.item} onClose={close} />}
      {action?.type === 'edit' && (
        <PlannedForm
          environment={action.item.environment}
          editing={action.item}
          defaultDate={action.item.planned_date ?? today}
          onClose={close}
        />
      )}
      {simple && action && (
        <ConfirmDialog
          title={messages[action.type]![0]}
          message={`${action.item.description}: ${messages[action.type]![1]}`}
          confirmLabel={messages[action.type]![2]}
          pending={run.isPending}
          error={run.error ? toUserMessage(run.error) : null}
          onCancel={close}
          onConfirm={() => run.mutate(action, { onSuccess: close })}
        />
      )}
    </>
  );
}
