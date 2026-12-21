import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import { budgetPercent } from '../../domain/planning';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import {
  useCategoryStatus,
  useFinanceMutation,
  useMonthOverview,
  useOverdue,
  usePendingTaxInvoices,
} from '../../lib/queries';
import type {
  CategoryMonthStatus,
  Environment,
  InvoiceSummary,
  Transaction,
} from '../../lib/types';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { ErrorState, Loading } from '../../ui/states';
import { ConfirmPlannedDialog } from '../planning/ConfirmPlannedDialog';

/** Resumo do mês: realizado, pendente e projeção de saldo ao fim do mês. */
export function MonthOverviewPanel({
  environment,
  month,
  monthEnd,
}: {
  environment: Environment;
  month: string;
  monthEnd: string;
}) {
  const overview = useMonthOverview(environment, month, monthEnd);
  if (overview.isPending) return <Loading />;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={overview.refetch} />;
  const o = overview.data;
  const past = monthEnd < todayInSaoPaulo();
  return (
    <dl className="summary-row overview" aria-label="Resumo do mês">
      <div>
        <dt>Receitas recebidas</dt>
        <dd>
          <Money value={o.income_received} />
        </dd>
      </div>
      {!past && (
        <div>
          <dt>A receber</dt>
          <dd>
            <Money value={o.income_pending} />
          </dd>
        </div>
      )}
      <div>
        <dt>Despesas do mês</dt>
        <dd>
          <Money value={o.expenses_month} />
        </dd>
      </div>
      {!past && (
        <div>
          <dt>A pagar</dt>
          <dd>
            <Money value={o.expenses_pending} />
          </dd>
        </div>
      )}
      {!past && (
        <div>
          <dt>Faturas a pagar</dt>
          <dd>
            <Money value={o.invoices_pending} />
          </dd>
        </div>
      )}
      <div className="highlight">
        <dt>{past ? 'Saldo no fim do mês' : 'Projeção fim do mês'}</dt>
        <dd>
          <Money value={o.projected_balance} />
        </dd>
      </div>
    </dl>
  );
}

/** Pendências: previsões atrasadas, faturas vencidas/fechadas e NF pendente (PJ). */
export function PendingPanel({
  environment,
  invoices,
  cardName,
}: {
  environment: Environment;
  invoices: InvoiceSummary[];
  cardName: Map<string, string>;
}) {
  const today = todayInSaoPaulo();
  const overdue = useOverdue(environment, today);
  const tax = usePendingTaxInvoices(environment === 'PJ');
  const [confirming, setConfirming] = useState<Transaction | null>(null);
  const markIssued = useFinanceMutation((id: string) =>
    api.updateTransaction(id, { invoice_tax_status: 'emitida' }),
  );
  // Fatura sem compras não é pendência.
  const unpaid = invoices.filter(
    (i) => i.total_amount > 0 && (i.status === 'vencida' || i.status === 'fechada'),
  );
  const overdueItems = overdue.data ?? [];
  const taxItems = environment === 'PJ' ? (tax.data ?? []) : [];
  const total = overdueItems.length + unpaid.length + taxItems.length;
  const error = overdue.error ?? tax.error;

  return (
    <section className="card" aria-labelledby={`pend-${environment}`}>
      <div className="section-header">
        <h2 id={`pend-${environment}`}>Pendências</h2>
        <Link to="/planejamento" className="header-link">
          Planejamento
        </Link>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => void overdue.refetch()} />
      ) : overdue.isPending ? (
        <Loading />
      ) : total === 0 ? (
        <p className="muted">Nada pendente.</p>
      ) : (
        <ul className="entry-list checklist">
          {overdueItems.map((t) => (
            <li key={t.id} className="statement-row">
              <span className="badge status-badge atrasado">Atrasado</span>
              <span className="entry-main">
                <span>{t.description}</span>
                <span className="muted small">
                  {t.kind === 'receita' ? 'Receber' : 'Pagar'} desde{' '}
                  {formatDateBR(t.planned_date ?? '')}
                </span>
              </span>
              <Money value={t.planned_amount ?? 0} />
              <button
                type="button"
                className="link-button"
                onClick={() => setConfirming(t)}
                aria-label={`Confirmar ${t.description}`}
              >
                Confirmar
              </button>
            </li>
          ))}
          {unpaid.map((i) => (
            <li key={i.invoice_id} className="statement-row">
              <span className={`badge status-badge ${i.status}`}>
                {i.status === 'vencida' ? 'Vencida' : 'Fechada'}
              </span>
              <span className="entry-main">
                <span>Fatura {cardName.get(i.card_id)}</span>
                <span className="muted small">Vence {formatDateBR(i.due_date)}</span>
              </span>
              <Money value={i.total_amount} />
              <Link to={`/cartao/${i.card_id}`} className="link-button">
                Ver fatura
              </Link>
            </li>
          ))}
          {taxItems.map((t) => (
            <li key={t.id} className="statement-row">
              <span className="badge status-badge previsto">NF</span>
              <span className="entry-main">
                <span>{t.description}</span>
                <span className="muted small">
                  NF pendente · recebido {formatDateBR(t.actual_date ?? '')}
                </span>
              </span>
              <Money value={t.actual_amount ?? 0} />
              <button
                type="button"
                className="link-button"
                disabled={markIssued.isPending}
                onClick={() => markIssued.mutate(t.id)}
                aria-label={`Marcar NF emitida: ${t.description}`}
              >
                NF emitida
              </button>
            </li>
          ))}
        </ul>
      )}
      {markIssued.error && (
        <p role="alert" className="error-text">
          {toUserMessage(markIssued.error)}
        </p>
      )}
      {confirming && <ConfirmPlannedDialog item={confirming} onClose={() => setConfirming(null)} />}
    </section>
  );
}

const LEVEL_LABEL = { ok: 'Dentro do limite', atencao: 'Atenção', excedido: 'Excedido' } as const;

/** Gasto por categoria no mês (compras no mês da compra) com limites opcionais. */
export function CategoryLimitsPanel({
  environment,
  month,
}: {
  environment: Environment;
  month: string;
}) {
  const status = useCategoryStatus(environment, month);
  const [editing, setEditing] = useState<CategoryMonthStatus | null>(null);
  const rows = (status.data ?? []).filter(
    (c) => !c.archived || c.spent > 0 || c.planned > 0 || c.budget !== null,
  );

  return (
    <section className="card" aria-labelledby={`cat-${environment}`}>
      <div className="section-header">
        <h2 id={`cat-${environment}`}>Categorias e limites</h2>
      </div>
      {status.isPending ? (
        <Loading />
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={status.refetch} />
      ) : rows.length === 0 ? (
        <p className="muted">Nenhuma categoria cadastrada.</p>
      ) : (
        <ul className="limit-list">
          {rows.map((c) => {
            const pct = budgetPercent(c.spent, c.budget);
            return (
              <li key={c.category_id} className={`limit-row level-${c.level}`}>
                <div className="limit-head">
                  <span className="limit-name">
                    <span className="dot" style={{ background: c.color }} aria-hidden />
                    {c.name}
                  </span>
                  <span>
                    <Money value={c.spent} />
                    {c.budget !== null && (
                      <span className="muted small">
                        {' '}
                        de <Money value={c.budget} />
                      </span>
                    )}
                  </span>
                </div>
                {pct !== null && (
                  <div
                    className="limit-bar"
                    role="meter"
                    aria-label={`${c.name}: ${pct}% do limite`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(pct, 100)}
                  >
                    <span style={{ width: `${Math.min(pct, 100)}%` }} />
                  </div>
                )}
                <div className="limit-foot muted small">
                  <span>
                    {c.level === 'sem_limite' ? 'Sem limite' : `${pct}% · ${LEVEL_LABEL[c.level]}`}
                    {c.planned > 0 && (
                      <>
                        {' '}
                        · previsto <Money value={c.planned} />
                      </>
                    )}
                  </span>
                  {!c.archived && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setEditing(c)}
                      aria-label={`Definir limite de ${c.name}`}
                    >
                      {c.budget === null ? 'Definir limite' : 'Alterar limite'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <BudgetDialog category={editing} month={month} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

function BudgetDialog({
  category,
  month,
  onClose,
}: {
  category: CategoryMonthStatus;
  month: string;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(
    category.budget === null ? '' : formatAmountInput(category.budget),
  );
  const [scope, setScope] = useState<'mes' | 'futuros'>('futuros');
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation((value: number | null) =>
    api.setCategoryBudget({ categoryId: category.category_id, month, amount: value, scope }),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    let value: number | null = null;
    if (amount.trim() !== '') {
      value = parseBRL(amount);
      if (value === null || value <= 0) return setError('Informe um valor válido ou deixe vazio.');
    }
    setError(null);
    save.mutate(value, { onSuccess: onClose });
  }

  return (
    <Modal title={`Limite: ${category.name}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Limite mensal (vazio = sem limite)">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
            />
          )}
        </Field>
        <fieldset className="field">
          <legend>Aplicar</legend>
          <label className="radio">
            <input
              type="radio"
              name="scope"
              checked={scope === 'mes'}
              onChange={() => setScope('mes')}
            />
            Só neste mês
          </label>
          <label className="radio">
            <input
              type="radio"
              name="scope"
              checked={scope === 'futuros'}
              onChange={() => setScope('futuros')}
            />
            Deste mês em diante
          </label>
        </fieldset>
        {(error ?? save.error) && (
          <p role="alert" className="error-text">
            {error ?? toUserMessage(save.error)}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={save.isPending}>
            Salvar limite
          </button>
        </div>
      </form>
    </Modal>
  );
}
