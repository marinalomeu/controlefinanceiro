import { useState } from 'react';
import { Link } from 'react-router-dom';
import { todayInSaoPaulo } from '../../domain/dates';
import { formatDateBR } from '../../domain/dates';
import { formatPeriod, periodFor, shiftPeriod } from '../../domain/period';
import { useAccounts, useCategories, useLedger } from '../../lib/queries';
import type { Environment, LedgerEntry } from '../../lib/types';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { categoryLabel } from '../categories/categoryOptions';
import { useOpenEntry } from '../entries/EntryContext';
import { groupEntries, summarize } from './groupEntries';

const TITLE: Record<Environment, string> = { PF: 'Pessoa Física', PJ: 'Pessoa Jurídica' };

export function EnvironmentPage({ environment }: { environment: Environment }) {
  const [period, setPeriod] = useState(() => periodFor('mes', todayInSaoPaulo()));
  const accounts = useAccounts();
  const categories = useCategories();
  const ledger = useLedger(environment, period.from, period.to);
  const openEntry = useOpenEntry();

  if (accounts.isPending) return <Loading />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;

  const envAccounts = accounts.data.filter((a) => a.environment === environment);
  const visible = envAccounts.filter((a) => !a.archived_at || a.total_balance !== 0);
  const accountName = new Map(accounts.data.map((a) => [a.id, a.name] as const));
  const available = envAccounts.reduce((s, a) => s + a.available_balance, 0);

  function editEntry(e: LedgerEntry) {
    if (e.source === 'receita' || e.source === 'despesa') {
      openEntry({ edit: { kind: 'transaction', id: e.source_id } });
    } else if (e.source.startsWith('transferencia')) {
      openEntry({ edit: { kind: 'transfer', id: e.source_id } });
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{TITLE[environment]}</h1>
          <p className="muted">
            Disponível hoje: <Money value={available} />
          </p>
        </div>
        <button
          type="button"
          className="button primary"
          onClick={() => openEntry({ environment, mode: 'despesa' })}
        >
          Novo lançamento
        </button>
      </div>

      {envAccounts.length === 0 ? (
        <EmptyState title="Nenhuma conta cadastrada">
          <Link className="button primary" to="/configuracoes">
            Cadastrar conta
          </Link>
        </EmptyState>
      ) : (
        <section aria-label="Contas" className="account-grid">
          {visible.map((a) => (
            <Link
              key={a.id}
              to={`/conta/${a.id}`}
              className="card account-card"
              style={{ borderTopColor: a.color }}
            >
              <span className="account-bank">{a.bank}</span>
              <span className="account-name">{a.name}</span>
              <Money value={a.available_balance} className="account-balance" />
              <span className="muted small">disponível</span>
            </Link>
          ))}
        </section>
      )}

      <section className="card" aria-labelledby="mov-title">
        <div className="section-header">
          <h2 id="mov-title">Movimentações</h2>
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

        {ledger.isPending ? (
          <Loading />
        ) : ledger.isError ? (
          <ErrorState error={ledger.error} onRetry={ledger.refetch} />
        ) : ledger.data.length === 0 ? (
          <p className="muted">Nenhuma movimentação realizada neste período.</p>
        ) : (
          <>
            <MonthSummary entries={ledger.data} />
            {groupEntries(ledger.data).map((g) => (
              <details key={g.key} className="entry-group" open>
                <summary>
                  <span>{g.label}</span>
                  <Money value={g.total} signed />
                </summary>
                <ul className="entry-list">
                  {g.entries.map((e) => (
                    <li key={`${e.source}-${e.source_id}`}>
                      <button
                        type="button"
                        className="entry-row"
                        onClick={() => editEntry(e)}
                        disabled={e.source === 'ajuste'}
                      >
                        <span className="entry-date">{formatDateBR(e.entry_date).slice(0, 5)}</span>
                        <span className="entry-main">
                          <span>{e.description}</span>
                          <span className="muted small">
                            {e.source === 'transferencia_saida'
                              ? `${accountName.get(e.account_id)} → ${accountName.get(e.counterpart_account_id ?? '')}`
                              : e.source === 'transferencia_entrada'
                                ? `${accountName.get(e.counterpart_account_id ?? '')} → ${accountName.get(e.account_id)}`
                                : [
                                    categoryLabel(categories.data ?? [], e.category_id),
                                    accountName.get(e.account_id),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                          </span>
                        </span>
                        <Money value={e.amount} signed />
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </>
        )}
      </section>
    </div>
  );
}

function MonthSummary({ entries }: { entries: LedgerEntry[] }) {
  const { income, expenses } = summarize(entries);
  return (
    <dl className="summary-row">
      <div>
        <dt>Receitas recebidas</dt>
        <dd>
          <Money value={income} />
        </dd>
      </div>
      <div>
        <dt>Despesas pagas</dt>
        <dd>
          <Money value={expenses} />
        </dd>
      </div>
    </dl>
  );
}
