import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { addMonths, formatPeriod, periodFor, shiftPeriod } from '../../domain/period';
import {
  useAccounts,
  useCards,
  useCategories,
  useExpenses,
  useInvoices,
  useLedger,
  useMonthOverview,
} from '../../lib/queries';
import type { Environment } from '../../lib/types';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { CardTile } from '../cards/CardTile';
import { categoryLabel } from '../categories/categoryOptions';
import { useOpenEntry } from '../entries/EntryContext';
import { groupEntries, toMonthItems, type MonthItem } from './groupEntries';
import { CashProjection } from './CashProjection';
import { CategoryLimitsPanel, MonthOverviewPanel, PendingPanel } from './PlanningPanels';

const TITLE: Record<Environment, string> = { PF: 'Pessoa Física', PJ: 'Pessoa Jurídica' };

export function EnvironmentPage({ environment }: { environment: Environment }) {
  const today = todayInSaoPaulo();
  const [period, setPeriod] = useState(() => periodFor('mes', today));
  const accounts = useAccounts();
  const cards = useCards();
  const categories = useCategories();
  const ledger = useLedger(environment, period.from, period.to);
  const expenses = useExpenses(environment, period.from, period.to);
  const overview = useMonthOverview(environment, period.from, period.to);
  const invoices = useInvoices({
    environment,
    fromMonth: addMonths(`${today.slice(0, 7)}-01`, -6),
  });
  const openEntry = useOpenEntry();

  if (accounts.isPending) return <Loading />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;

  const envAccounts = accounts.data.filter((a) => a.environment === environment);
  const visible = envAccounts.filter((a) => !a.archived_at || a.total_balance !== 0);
  const envCards = (cards.data ?? []).filter(
    (c) => c.environment === environment && !c.archived_at,
  );
  const accountName = new Map(accounts.data.map((a) => [a.id, a.name] as const));
  const cardName = new Map((cards.data ?? []).map((c) => [c.id, c.name] as const));

  function editEntry(e: MonthItem) {
    if (e.source === 'receita' || e.source === 'despesa') {
      openEntry({ edit: { kind: 'transaction', id: e.source_id } });
    } else if (e.source === 'compra_cartao') {
      openEntry({ edit: { kind: 'purchase', id: e.source_id } });
    } else if (e.source.startsWith('transferencia')) {
      openEntry({ edit: { kind: 'transfer', id: e.source_id } });
    }
  }

  function detail(e: MonthItem): string {
    const from = accountName.get(e.counterpart_account_id ?? '');
    const own = accountName.get(e.account_id ?? '');
    if (e.source === 'transferencia_saida') return `${own} → ${from}`;
    if (e.source === 'transferencia_entrada') return `${from} → ${own}`;
    if (e.source === 'compra_cartao') {
      return [
        categoryLabel(categories.data ?? [], e.category_id),
        cardName.get(e.card_id ?? ''),
        e.installments > 1 ? `${e.installments}x` : '',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    return [categoryLabel(categories.data ?? [], e.category_id), own].filter(Boolean).join(' · ');
  }

  const loadingMonth = ledger.isPending || expenses.isPending;
  const monthError = ledger.error ?? expenses.error;
  const items = ledger.data && expenses.data ? toMonthItems(ledger.data, expenses.data) : [];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{TITLE[environment]}</h1>
        </div>
        <div className="header-actions">
          <div className="period-nav">
            <button
              type="button"
              className="icon-button"
              aria-label="Mês anterior"
              onClick={() => setPeriod((p) => shiftPeriod(p, -1))}
            >
              ‹
            </button>
            <span aria-live="polite" className="period-label">
              {formatPeriod(period)}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Próximo mês"
              onClick={() => setPeriod((p) => shiftPeriod(p, 1))}
            >
              ›
            </button>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => openEntry({ environment, mode: 'despesa' })}
          >
            Novo lançamento
          </button>
        </div>
      </div>

      {envAccounts.length > 0 && (
        <CashProjection
          overview={overview.data}
          monthEnd={period.to}
          error={overview.error}
          onRetry={overview.refetch}
        />
      )}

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
              style={{ '--accent': a.color } as CSSProperties}
            >
              <span className="account-head">
                <span className="bank-mark" aria-hidden="true">
                  {a.bank.trim().charAt(0).toUpperCase()}
                </span>
                <span className="account-bank">{a.bank}</span>
              </span>
              <span className="account-name">{a.name}</span>
              <Money value={a.available_balance} className="account-balance" />
              <span className="muted small">disponível</span>
            </Link>
          ))}
        </section>
      )}

      {envCards.length > 0 && (
        <section aria-label="Cartões" className="account-grid">
          {envCards.map((c) => (
            <CardTile
              key={c.id}
              card={c}
              invoices={(invoices.data ?? []).filter((i) => i.card_id === c.id)}
            />
          ))}
        </section>
      )}

      <section className="card" aria-labelledby="resumo-title">
        <div className="section-header">
          <h2 id="resumo-title">Resumo do mês</h2>
        </div>
        <MonthOverviewPanel environment={environment} month={period.from} monthEnd={period.to} />
      </section>

      <div className="planning-grid">
        <PendingPanel
          environment={environment}
          invoices={invoices.data ?? []}
          cardName={cardName}
        />
        <CategoryLimitsPanel environment={environment} month={period.from} />
      </div>

      <section className="card" aria-labelledby="mov-title">
        <div className="section-header">
          <h2 id="mov-title">Movimentações</h2>
          <span className="muted">{formatPeriod(period)}</span>
        </div>

        {loadingMonth ? (
          <Loading />
        ) : monthError ? (
          <ErrorState
            error={monthError}
            onRetry={() => {
              void ledger.refetch();
              void expenses.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <p className="muted">Nenhuma movimentação realizada neste período.</p>
        ) : (
          <>
            {groupEntries(items).map((g) => (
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
                        disabled={
                          e.source === 'ajuste' ||
                          e.source === 'pagamento_fatura' ||
                          e.source === 'rendimento'
                        }
                      >
                        <span className="entry-date">{formatDateBR(e.entry_date).slice(0, 5)}</span>
                        <span className="entry-main">
                          <span>{e.description}</span>
                          <span className="muted small">{detail(e)}</span>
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
