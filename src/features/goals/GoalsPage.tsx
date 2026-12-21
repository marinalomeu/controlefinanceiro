import { useState } from 'react';
import { Link } from 'react-router-dom';
import { goalPercent } from '../../domain/goals';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useFinanceMutation, useGoals, useWishes } from '../../lib/queries';
import type { Environment, GoalProgress, ReserveKind, Wish } from '../../lib/types';
import { ConfirmDialog } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { ReserveDialog } from '../reserves/ReserveDialog';
import { ReserveHistory } from '../reserves/ReserveHistory';
import { GoalForm } from './GoalForm';
import { WishForm } from './WishForm';

type GoalAction =
  | { type: 'new' | 'wish-new' }
  | { type: 'edit' | 'archive' | 'unarchive' | 'delete'; goal: GoalProgress }
  | { type: 'move'; goal: GoalProgress; kind: ReserveKind }
  | { type: 'wish-edit' | 'wish-delete' | 'wish-convert'; wish: Wish }
  | null;

export function GoalsPage() {
  const [environment, setEnvironment] = useState<Environment>('PF');
  const goals = useGoals(environment);
  const wishes = useWishes(environment);
  const accounts = useAccounts();
  const [action, setAction] = useState<GoalAction>(null);
  const close = () => setAction(null);
  const accountName = new Map((accounts.data ?? []).map((a) => [a.id, a.name] as const));

  const run = useFinanceMutation(async (a: NonNullable<GoalAction>) => {
    if (a.type === 'archive')
      await api.updateGoal(a.goal.goal_id, { archived_at: new Date().toISOString() });
    if (a.type === 'unarchive') await api.updateGoal(a.goal.goal_id, { archived_at: null });
    if (a.type === 'delete') await api.deleteGoal(a.goal.goal_id);
    if (a.type === 'wish-delete') await api.deleteWish(a.wish.id);
  });

  const active = (goals.data ?? []).filter((g) => !g.archived_at);
  const archived = (goals.data ?? []).filter((g) => g.archived_at);
  const goalTitle = new Map((goals.data ?? []).map((g) => [g.goal_id, g.title] as const));

  const confirmTexts: Record<string, [string, (n: string) => string, string]> = {
    archive: [
      'Arquivar meta',
      (n) => `"${n}" sai da lista ativa e não recebe aportes. O valor guardado continua reservado.`,
      'Arquivar',
    ],
    unarchive: ['Reativar meta', (n) => `"${n}" volta a receber aportes.`, 'Reativar'],
    delete: [
      'Excluir meta',
      (n) => `Excluir "${n}"? Só é possível sem valor guardado. O histórico fica na auditoria.`,
      'Excluir',
    ],
    'wish-delete': ['Excluir desejo', (n) => `Excluir o desejo "${n}"?`, 'Excluir'],
  };
  const confirm =
    action && action.type in confirmTexts
      ? {
          texts: confirmTexts[action.type]!,
          name: 'goal' in action ? action.goal.title : 'wish' in action ? action.wish.title : '',
        }
      : null;

  function goalCard(g: GoalProgress) {
    const pct = goalPercent(g.saved_amount, g.target_amount);
    const virtual = !g.account_id;
    return (
      <li key={g.goal_id} className="card goal-card">
        <div className="limit-head">
          <h3 className="goal-title">{g.title}</h3>
          <span className="badge">
            {virtual ? 'Virtual' : `Reserva em ${accountName.get(g.account_id ?? '') ?? ''}`}
          </span>
        </div>
        <div
          className={`limit-bar goal-bar ${pct >= 100 ? 'done' : ''}`}
          role="meter"
          aria-label={`${g.title}: ${pct}% da meta`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(pct, 100)}
        >
          <span style={{ width: `${Math.min(pct, 100)}%` }} />
        </div>
        <p className="goal-numbers">
          <Money value={g.saved_amount} /> <span className="muted">de</span>{' '}
          <Money value={g.target_amount} /> <span className="muted">· {pct}%</span>
        </p>
        <p className="muted small">
          {g.remaining_amount > 0 ? (
            <>
              Faltam <Money value={g.remaining_amount} />
            </>
          ) : (
            'Meta atingida'
          )}
        </p>
        <div className="goal-actions">
          {!g.archived_at && (
            <>
              <button
                type="button"
                className="button primary small"
                onClick={() => setAction({ type: 'move', goal: g, kind: 'guardar' })}
              >
                Aportar
              </button>
              <button
                type="button"
                className="button ghost small"
                disabled={g.saved_amount <= 0}
                onClick={() => setAction({ type: 'move', goal: g, kind: 'retirar' })}
              >
                Retirar
              </button>
              <button
                type="button"
                className="button ghost small"
                onClick={() => setAction({ type: 'move', goal: g, kind: 'rendimento' })}
              >
                Rendimento
              </button>
            </>
          )}
          <button
            type="button"
            className="link-button"
            onClick={() => setAction({ type: 'edit', goal: g })}
          >
            Editar
          </button>
          <button
            type="button"
            className="link-button"
            onClick={() => {
              run.reset();
              setAction({ type: g.archived_at ? 'unarchive' : 'archive', goal: g });
            }}
          >
            {g.archived_at ? 'Reativar' : 'Arquivar'}
          </button>
          <button
            type="button"
            className="link-button danger"
            onClick={() => {
              run.reset();
              setAction({ type: 'delete', goal: g });
            }}
          >
            Excluir
          </button>
        </div>
        <details className="goal-history">
          <summary>Histórico</summary>
          <ReserveHistory filter={{ goalId: g.goal_id }} goalNames={goalTitle} virtual={virtual} />
        </details>
      </li>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Metas e desejos</h1>
        <div className="header-actions">
          <div className="segmented" role="radiogroup" aria-label="Ambiente">
            {(['PF', 'PJ'] as Environment[]).map((env) => (
              <button
                key={env}
                type="button"
                role="radio"
                aria-checked={environment === env}
                className={environment === env ? 'active' : ''}
                onClick={() => setEnvironment(env)}
              >
                {env}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => setAction({ type: 'new' })}
          >
            Nova meta
          </button>
        </div>
      </div>

      <section aria-labelledby="metas-title">
        <h2 id="metas-title" className="visually-hidden">
          Metas
        </h2>
        {goals.isPending ? (
          <Loading />
        ) : goals.isError ? (
          <ErrorState error={goals.error} onRetry={goals.refetch} />
        ) : active.length === 0 ? (
          <EmptyState title="Nenhuma meta ativa">
            <p className="muted">
              Uma meta pode ficar reservada numa conta ou ser só um acompanhamento virtual.
            </p>
          </EmptyState>
        ) : (
          <ul className="goal-grid">{active.map(goalCard)}</ul>
        )}
        {archived.length > 0 && (
          <details className="archived-goals">
            <summary>Arquivadas ({archived.length})</summary>
            <ul className="goal-grid">{archived.map(goalCard)}</ul>
          </details>
        )}
      </section>

      <section className="card" aria-labelledby="desejos-title">
        <div className="section-header">
          <h2 id="desejos-title">Desejos</h2>
          <button
            type="button"
            className="button ghost"
            onClick={() => setAction({ type: 'wish-new' })}
          >
            Novo desejo
          </button>
        </div>
        {wishes.isPending ? (
          <Loading />
        ) : wishes.isError ? (
          <ErrorState error={wishes.error} onRetry={wishes.refetch} />
        ) : wishes.data.length === 0 ? (
          <p className="muted">Nenhum desejo anotado. Desejos não comprometem o caixa.</p>
        ) : (
          <ul className="entry-list">
            {wishes.data.map((w) => (
              <li key={w.id} className="statement-row">
                <span className="entry-main">
                  <span>{w.title}</span>
                  {w.notes && <span className="muted small">{w.notes}</span>}
                </span>
                {w.target_amount !== null ? (
                  <Money value={w.target_amount} />
                ) : (
                  <span className="muted small">sem valor</span>
                )}
                <span className="row-actions">
                  {w.converted_goal_id ? (
                    <span className="badge">Virou meta</span>
                  ) : (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setAction({ type: 'wish-convert', wish: w })}
                    >
                      Virar meta
                    </button>
                  )}
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setAction({ type: 'wish-edit', wish: w })}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    className="link-button danger"
                    onClick={() => {
                      run.reset();
                      setAction({ type: 'wish-delete', wish: w });
                    }}
                  >
                    Excluir
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="muted small">
        Metas com conta vinculada aparecem no reservado da conta (veja em{' '}
        <Link to={`/${environment.toLowerCase()}`}>{environment}</Link>); o valor não é somado duas
        vezes.
      </p>

      {action?.type === 'new' && <GoalForm environment={environment} onClose={close} />}
      {action?.type === 'edit' && (
        <GoalForm environment={environment} editing={action.goal} onClose={close} />
      )}
      {action?.type === 'wish-convert' && (
        <GoalForm environment={environment} fromWish={action.wish} onClose={close} />
      )}
      {action?.type === 'wish-new' && <WishForm environment={environment} onClose={close} />}
      {action?.type === 'wish-edit' && (
        <WishForm environment={environment} editing={action.wish} onClose={close} />
      )}
      {action?.type === 'move' && (
        <ReserveDialog
          title={`${action.goal.title}`}
          accountId={null}
          goalId={action.goal.goal_id}
          virtual={!action.goal.account_id}
          initialKind={action.kind}
          available={accounts.data?.find((a) => a.id === action.goal.account_id)?.available_balance}
          reserved={action.goal.saved_amount}
          onClose={close}
        />
      )}
      {confirm && action && (
        <ConfirmDialog
          title={confirm.texts[0]}
          message={confirm.texts[1](confirm.name)}
          confirmLabel={confirm.texts[2]}
          pending={run.isPending}
          error={run.error ? toUserMessage(run.error) : null}
          onCancel={close}
          onConfirm={() => run.mutate(action, { onSuccess: close })}
        />
      )}
    </div>
  );
}
