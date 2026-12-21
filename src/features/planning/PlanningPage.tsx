import { useState } from 'react';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { formatPeriod, periodFor, shiftPeriod } from '../../domain/period';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useFinanceMutation, usePlanned, useRecurrences } from '../../lib/queries';
import type { Environment, RecurrenceRule } from '../../lib/types';
import { ConfirmDialog } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { PlannedForm } from './PlannedForm';
import { PlannedList } from './PlannedList';

export function PlanningPage() {
  const today = todayInSaoPaulo();
  const [environment, setEnvironment] = useState<Environment>('PF');
  const [period, setPeriod] = useState(() => periodFor('mes', today));
  const [creating, setCreating] = useState(false);
  const planned = usePlanned(environment, period.from, period.to);
  const items = planned.data ?? [];
  const income = items.filter((t) => t.kind === 'receita');
  const expenses = items.filter((t) => t.kind === 'despesa');

  return (
    <div className="page">
      <div className="page-header">
        <h1>Planejamento</h1>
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
          <button type="button" className="button primary" onClick={() => setCreating(true)}>
            Nova previsão
          </button>
        </div>
      </div>

      <section className="card" aria-labelledby="prev-title">
        <div className="section-header">
          <h2 id="prev-title">Previsões</h2>
          <div className="period-nav">
            <button
              type="button"
              className="icon-button"
              aria-label="Mês anterior"
              onClick={() => setPeriod((p) => shiftPeriod(p, -1))}
            >
              ‹
            </button>
            <span aria-live="polite">{formatPeriod(period)}</span>
            <button
              type="button"
              className="icon-button"
              aria-label="Próximo mês"
              onClick={() => setPeriod((p) => shiftPeriod(p, 1))}
            >
              ›
            </button>
          </div>
        </div>
        {planned.isPending ? (
          <Loading />
        ) : planned.isError ? (
          <ErrorState error={planned.error} onRetry={planned.refetch} />
        ) : items.length === 0 ? (
          <p className="muted">Nenhuma previsão neste mês.</p>
        ) : (
          <>
            {income.length > 0 && (
              <>
                <h3 className="group-title">Receitas</h3>
                <PlannedList items={income} />
              </>
            )}
            {expenses.length > 0 && (
              <>
                <h3 className="group-title">Despesas</h3>
                <PlannedList items={expenses} />
              </>
            )}
          </>
        )}
      </section>

      <Recurrences environment={environment} />

      {creating && (
        <PlannedForm
          environment={environment}
          defaultDate={period.from > today ? period.from : today}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

function Recurrences({ environment }: { environment: Environment }) {
  const today = todayInSaoPaulo();
  const rules = useRecurrences(environment);
  const [ending, setEnding] = useState<RecurrenceRule | null>(null);
  const end = useFinanceMutation((r: RecurrenceRule) => api.endRecurrence(r.id, today));
  const active = (rules.data ?? []).filter(
    (r) => (!r.end_date || r.end_date >= today) && (!r.end_date || r.end_date >= r.start_date),
  );

  return (
    <section className="card" aria-labelledby="rec-title">
      <div className="section-header">
        <h2 id="rec-title">Recorrências ativas</h2>
      </div>
      {rules.isPending ? (
        <Loading />
      ) : rules.isError ? (
        <ErrorState error={rules.error} onRetry={rules.refetch} />
      ) : active.length === 0 ? (
        <EmptyState title="Nenhuma recorrência ativa" />
      ) : (
        <ul className="entry-list">
          {active.map((r) => (
            <li key={r.id} className="statement-row">
              <span className="entry-main">
                <span>{r.description}</span>
                <span className="muted small">
                  {r.frequency === 'mensal' ? 'Todo mês' : 'Todo ano'} desde{' '}
                  {formatDateBR(r.start_date)}
                  {r.end_date ? ` até ${formatDateBR(r.end_date)}` : ''}
                  {r.is_estimate ? ' · estimado' : ''}
                </span>
              </span>
              <Money value={r.kind === 'despesa' ? -r.amount : r.amount} signed />
              <span className="row-actions">
                <button
                  type="button"
                  className="link-button danger"
                  onClick={() => {
                    end.reset();
                    setEnding(r);
                  }}
                >
                  Encerrar
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {ending && (
        <ConfirmDialog
          title="Encerrar recorrência"
          message={`"${ending.description}" deixa de gerar previsões a partir de hoje. Previsões já confirmadas ou anteriores ficam no histórico.`}
          confirmLabel="Encerrar"
          pending={end.isPending}
          error={end.error ? toUserMessage(end.error) : null}
          onCancel={() => setEnding(null)}
          onConfirm={() => end.mutate(ending, { onSuccess: () => setEnding(null) })}
        />
      )}
    </section>
  );
}
