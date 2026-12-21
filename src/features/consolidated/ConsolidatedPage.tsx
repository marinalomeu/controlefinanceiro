import { useState } from 'react';
import { todayInSaoPaulo } from '../../domain/dates';
import { sumOverviews } from '../../domain/consolidated';
import { formatPeriod, periodFor, shiftPeriod } from '../../domain/period';
import { useAccounts, useMonthOverview } from '../../lib/queries';
import type { MonthOverview } from '../../lib/types';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { CashProjection } from '../environment/CashProjection';

const ROWS: { key: keyof MonthOverview; label: string; futureOnly?: boolean }[] = [
  { key: 'income_received', label: 'Receitas recebidas' },
  { key: 'income_pending', label: 'A receber', futureOnly: true },
  { key: 'expenses_month', label: 'Despesas do mês' },
  { key: 'expenses_pending', label: 'A pagar', futureOnly: true },
  { key: 'invoices_pending', label: 'Faturas a pagar', futureOnly: true },
  { key: 'after_bills_balance', label: 'Após contas previstas', futureOnly: true },
];

/** Visão analítica PF + PJ. Somente leitura: sem lançamentos nem extrato unificado. */
export function ConsolidatedPage() {
  const today = todayInSaoPaulo();
  const [period, setPeriod] = useState(() => periodFor('mes', today));
  const accounts = useAccounts();
  const pf = useMonthOverview('PF', period.from, period.to);
  const pj = useMonthOverview('PJ', period.from, period.to);
  const past = period.to < today;

  if (accounts.isPending) return <Loading />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;
  const visible = accounts.data.filter((a) => !a.archived_at || a.total_balance !== 0);
  const sum = (k: 'reserved_balance' | 'total_balance') => visible.reduce((s, a) => s + a[k], 0);

  const overviewError = pf.error ?? pj.error;
  const both = pf.data && pj.data ? { PF: pf.data, PJ: pj.data } : null;
  const total = both ? sumOverviews(both.PF, both.PJ) : null;
  const projectionLabel = past ? 'Disponível no fim do mês' : 'Caixa projetado';

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>Consolidado</h1>
          <p className="muted small">Somente leitura. Lançamentos são feitos em PF ou PJ.</p>
        </div>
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

      {visible.length === 0 ? (
        <EmptyState title="Nenhuma conta cadastrada" />
      ) : (
        <>
          <CashProjection
            overview={total}
            monthEnd={period.to}
            error={overviewError}
            onRetry={() => {
              void pf.refetch();
              void pj.refetch();
            }}
          />
          <dl className="balance-cards consolidated-totals">
            <div className="card">
              <dt>Reservado hoje</dt>
              <dd>
                <Money value={sum('reserved_balance')} />
              </dd>
            </div>
            <div className="card">
              <dt>Total hoje</dt>
              <dd>
                <Money value={sum('total_balance')} />
              </dd>
            </div>
          </dl>
        </>
      )}

      <section className="card" aria-labelledby="cons-mes">
        <div className="section-header">
          <h2 id="cons-mes">Resumo do mês</h2>
        </div>
        {overviewError ? (
          <ErrorState
            error={overviewError}
            onRetry={() => {
              void pf.refetch();
              void pj.refetch();
            }}
          />
        ) : !both || !total ? (
          <Loading />
        ) : (
          <div className="table-scroll">
            <table className="summary-table">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Item</span>
                  </th>
                  <th scope="col">PF</th>
                  <th scope="col">PJ</th>
                  <th scope="col">Consolidado</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.filter((r) => !(past && r.futureOnly)).map((r) => (
                  <tr key={r.key}>
                    <th scope="row">{r.label}</th>
                    <td>
                      <Money value={both.PF[r.key]} />
                    </td>
                    <td>
                      <Money value={both.PJ[r.key]} />
                    </td>
                    <td>
                      <Money value={total[r.key]} />
                    </td>
                  </tr>
                ))}
                <tr className="total-row">
                  <th scope="row">{projectionLabel}</th>
                  <td>
                    <Money value={both.PF.projected_balance} />
                  </td>
                  <td>
                    <Money value={both.PJ.projected_balance} />
                  </td>
                  <td>
                    <Money value={total.projected_balance} />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">
          Transferências entre PF e PJ não aparecem como receita nem despesa.
          {total &&
            total.overdue_count > 0 &&
            ` Há ${total.overdue_count} previsão(ões) atrasada(s).`}
        </p>
      </section>

      <section className="card" aria-labelledby="cons-contas">
        <div className="section-header">
          <h2 id="cons-contas">Disponível por conta</h2>
        </div>
        <ul className="entry-list">
          {visible.map((a) => (
            <li key={a.id} className="statement-row">
              <span className="bank-dot" style={{ background: a.color }} aria-hidden />
              <span className="entry-main">
                <span>{a.name}</span>
                <span className="muted small">
                  {a.environment} · {a.bank}
                </span>
              </span>
              <span className="entry-amounts">
                <Money value={a.available_balance} />
                {a.reserved_balance !== 0 && (
                  <span className="muted small">
                    reservado <Money value={a.reserved_balance} />
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
