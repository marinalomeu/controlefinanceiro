import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import { parseBRL } from '../../domain/money';
import { formatPeriod, periodFor, shiftPeriod, type PeriodKind } from '../../domain/period';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useCategories, useFinanceMutation, useStatement } from '../../lib/queries';
import type { StatementEntry } from '../../lib/types';
import { ConfirmDialog, Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { categoryLabel } from '../categories/categoryOptions';
import { useOpenEntry } from '../entries/EntryContext';
import { Field } from '../../ui/Field';
import { AccountReserves } from '../reserves/AccountReserves';

const PERIOD_LABEL: Record<PeriodKind, string> = { dia: 'Dia', semana: 'Semana', mes: 'Mês' };

export function AccountPage() {
  const { id = '' } = useParams();
  const accounts = useAccounts();
  const categories = useCategories();
  const [period, setPeriod] = useState(() => periodFor('mes', todayInSaoPaulo()));
  const statement = useStatement(id, period.from, period.to);
  const openEntry = useOpenEntry();
  const [adjusting, setAdjusting] = useState(false);
  const [deleting, setDeleting] = useState<StatementEntry | null>(null);
  const remove = useFinanceMutation(async (e: StatementEntry) => {
    if (e.source === 'receita' || e.source === 'despesa') await api.deleteTransaction(e.source_id);
    else if (e.source === 'ajuste') await api.deleteAdjustment(e.source_id);
    else await api.deleteTransfer(e.source_id);
  });

  if (accounts.isPending) return <Loading />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;
  const account = accounts.data.find((a) => a.id === id);
  if (!account) return <EmptyState title="Conta não encontrada" />;
  const names = new Map(accounts.data.map((a) => [a.id, a.name] as const));

  function detail(e: StatementEntry): string {
    if (e.source === 'transferencia_saida')
      return `Para ${names.get(e.counterpart_account_id ?? '') ?? ''}`;
    if (e.source === 'transferencia_entrada')
      return `De ${names.get(e.counterpart_account_id ?? '') ?? ''}`;
    if (e.source === 'ajuste') return 'Ajuste de saldo';
    if (e.source === 'pagamento_fatura') return 'Pagamento de fatura (desfaça pela tela do cartão)';
    if (e.source === 'rendimento') return 'Rendimento da reserva (gerencie em Reservas)';
    return categoryLabel(categories.data ?? [], e.category_id);
  }

  return (
    <div className="page">
      <Link to={`/${account.environment.toLowerCase()}`} className="back-link">
        ‹ {account.environment}
      </Link>
      <div className="page-header">
        <div>
          <span className="account-bank">{account.bank}</span>
          <h1>
            {account.name}
            {account.archived_at && <span className="badge">Arquivada</span>}
          </h1>
        </div>
        <div className="header-actions">
          <button type="button" className="button ghost" onClick={() => setAdjusting(true)}>
            Ajustar saldo
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() =>
              openEntry({
                environment: account.environment,
                accountId: account.id,
                mode: 'despesa',
              })
            }
          >
            Novo lançamento
          </button>
        </div>
      </div>

      <dl className="balance-cards" style={{ borderTopColor: account.color }}>
        <div className="card">
          <dt>Disponível</dt>
          <dd>
            <Money value={account.available_balance} />
          </dd>
        </div>
        <div className="card">
          <dt>Reservado</dt>
          <dd>
            <Money value={account.reserved_balance} />
          </dd>
        </div>
        <div className="card">
          <dt>Total</dt>
          <dd>
            <Money value={account.total_balance} />
          </dd>
        </div>
      </dl>

      <section className="card" aria-labelledby="extrato-title">
        <div className="section-header">
          <h2 id="extrato-title">Extrato</h2>
          <div className="segmented small" role="radiogroup" aria-label="Período">
            {(Object.keys(PERIOD_LABEL) as PeriodKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={period.kind === k}
                className={period.kind === k ? 'active' : ''}
                onClick={() =>
                  setPeriod(periodFor(k, period.kind === k ? period.from : todayInSaoPaulo()))
                }
              >
                {PERIOD_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="period-nav">
            <button
              type="button"
              className="icon-button"
              aria-label="Período anterior"
              onClick={() => setPeriod((p) => shiftPeriod(p, -1))}
            >
              ‹
            </button>
            <span aria-live="polite">{formatPeriod(period)}</span>
            <button
              type="button"
              className="icon-button"
              aria-label="Próximo período"
              onClick={() => setPeriod((p) => shiftPeriod(p, 1))}
            >
              ›
            </button>
          </div>
        </div>

        {statement.isPending ? (
          <Loading />
        ) : statement.isError ? (
          <ErrorState error={statement.error} onRetry={statement.refetch} />
        ) : (
          <>
            <p className="muted statement-line">
              Saldo anterior: <Money value={statement.data.openingBalance} />
            </p>
            {statement.data.entries.length === 0 ? (
              <p className="muted">Nenhum movimento no período.</p>
            ) : (
              <ul className="entry-list">
                {statement.data.entries.map((e) => (
                  <li key={`${e.source}-${e.source_id}`} className="statement-row">
                    <span className="entry-date">{formatDateBR(e.entry_date).slice(0, 5)}</span>
                    <span className="entry-main">
                      <span>{e.description}</span>
                      <span className="muted small">{detail(e)}</span>
                    </span>
                    <span className="entry-amounts">
                      <Money value={e.amount} signed />
                      <span className="muted small">
                        saldo <Money value={e.running_balance} />
                      </span>
                    </span>
                    {e.source !== 'saldo_inicial' &&
                      e.source !== 'pagamento_fatura' &&
                      e.source !== 'rendimento' && (
                        <span className="row-actions">
                          {e.source !== 'ajuste' && (
                            <button
                              type="button"
                              className="link-button"
                              onClick={() =>
                                openEntry({
                                  edit: {
                                    kind:
                                      e.source === 'receita' || e.source === 'despesa'
                                        ? 'transaction'
                                        : 'transfer',
                                    id: e.source_id,
                                  },
                                })
                              }
                            >
                              Editar
                            </button>
                          )}
                          <button
                            type="button"
                            className="link-button danger"
                            onClick={() => {
                              remove.reset();
                              setDeleting(e);
                            }}
                          >
                            Excluir
                          </button>
                        </span>
                      )}
                  </li>
                ))}
              </ul>
            )}
            <p className="muted statement-line">
              Saldo final do período:{' '}
              <Money
                value={
                  statement.data.entries.at(-1)?.running_balance ?? statement.data.openingBalance
                }
              />
            </p>
          </>
        )}
      </section>

      <AccountReserves account={account} />

      {adjusting && <AdjustmentDialog accountId={account.id} onClose={() => setAdjusting(false)} />}
      {deleting && (
        <ConfirmDialog
          title="Excluir movimento"
          message={`Excluir "${deleting.description}"? O saldo será recalculado e o histórico preservado na auditoria.`}
          confirmLabel="Excluir"
          pending={remove.isPending}
          error={remove.error ? toUserMessage(remove.error) : null}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting, { onSuccess: () => setDeleting(null) })}
        />
      )}
    </div>
  );
}

function AdjustmentDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const [id] = useState(() => crypto.randomUUID());
  const [direction, setDirection] = useState<1 | -1>(-1);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayInSaoPaulo());
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const mutation = useFinanceMutation(api.createAdjustment);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const cents = parseBRL(amount);
    if (cents === null || cents <= 0) return setError('Informe um valor válido.');
    if (reason.trim().length < 3) return setError('Informe o motivo do ajuste.');
    try {
      await mutation.mutateAsync({
        id,
        account_id: accountId,
        amount: direction * cents,
        adjustment_date: date,
        reason: reason.trim(),
      });
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title="Ajustar saldo" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <p className="muted">
          Use para corrigir diferenças com o extrato do banco. O ajuste não é receita nem despesa.
        </p>
        <div className="segmented small" role="radiogroup" aria-label="Sentido do ajuste">
          {(
            [
              [1, 'Aumentar'],
              [-1, 'Diminuir'],
            ] as const
          ).map(([d, label]) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={direction === d}
              className={direction === d ? 'active' : ''}
              onClick={() => setDirection(d)}
            >
              {label}
            </button>
          ))}
        </div>
        <Field label="Valor (R$)">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Motivo">
          {(id) => (
            <input
              id={id}
              value={reason}
              maxLength={200}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <Field label="Data">
          {(id) => (
            <input
              id={id}
              type="date"
              value={date}
              max={todayInSaoPaulo()}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
        </Field>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={mutation.isPending}>
            Registrar ajuste
          </button>
        </div>
      </form>
    </Modal>
  );
}
