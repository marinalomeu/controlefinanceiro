import { useState, type FormEvent } from 'react';
import { todayInSaoPaulo } from '../../domain/dates';
import { formatAmountInput, parseBRL } from '../../domain/money';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useFinanceMutation } from '../../lib/queries';
import type { AccountWithBalance, Environment } from '../../lib/types';
import { Modal } from '../../ui/Modal';
import { Money } from '../../ui/Money';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { BANK_PRESETS } from './bankPresets';
import { Field } from '../../ui/Field';

export function AccountsSettings({ environment }: { environment: Environment }) {
  const accounts = useAccounts();
  const [editing, setEditing] = useState<AccountWithBalance | 'new' | null>(null);
  const archive = useFinanceMutation((a: AccountWithBalance) =>
    api.updateAccount(a.id, { archived_at: a.archived_at ? null : new Date().toISOString() }),
  );

  if (accounts.isPending) return <Loading />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;
  const list = accounts.data
    .filter((a) => a.environment === environment)
    .sort((a, b) => Number(Boolean(a.archived_at)) - Number(Boolean(b.archived_at)));

  return (
    <section aria-labelledby="contas-title">
      <div className="section-header">
        <h2 id="contas-title">Contas {environment}</h2>
        <button type="button" className="button primary" onClick={() => setEditing('new')}>
          Nova conta
        </button>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Nenhuma conta neste ambiente" />
      ) : (
        <ul className="settings-list">
          {list.map((a) => (
            <li key={a.id} className="card settings-item" style={{ borderLeftColor: a.color }}>
              <span className="entry-main">
                <span>
                  {a.name} {a.archived_at && <span className="badge">Arquivada</span>}
                </span>
                <span className="muted small">{a.bank}</span>
              </span>
              <Money value={a.total_balance} />
              <span className="row-actions">
                <button type="button" className="link-button" onClick={() => setEditing(a)}>
                  Editar
                </button>
                <button
                  type="button"
                  className="link-button"
                  disabled={archive.isPending}
                  onClick={() => archive.mutate(a)}
                >
                  {a.archived_at ? 'Reativar' : 'Arquivar'}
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
        <AccountDialog
          environment={environment}
          account={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

function AccountDialog({
  environment,
  account,
  onClose,
}: {
  environment: Environment;
  account: AccountWithBalance | null;
  onClose: () => void;
}) {
  const preset = BANK_PRESETS.find((p) => p.bank === account?.bank);
  const [bankChoice, setBankChoice] = useState(
    account ? (preset ? account.bank : 'outro') : 'Nubank',
  );
  const [customBank, setCustomBank] = useState(account && !preset ? account.bank : '');
  const [name, setName] = useState(account?.name ?? '');
  const [color, setColor] = useState(account?.color ?? '#820ad1');
  const [opening, setOpening] = useState(
    account ? formatAmountInput(account.opening_balance) : '0,00',
  );
  const [openingDate, setOpeningDate] = useState(account?.opening_date ?? todayInSaoPaulo());
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async () => {
    const bank = bankChoice === 'outro' ? customBank.trim() : bankChoice;
    const input = {
      bank,
      name: name.trim(),
      color,
      opening_balance: parseBRL(opening) ?? 0,
      opening_date: openingDate,
    };
    if (account) await api.updateAccount(account.id, input);
    else await api.createAccount({ environment, ...input });
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('Informe o nome da conta.');
    if (bankChoice === 'outro' && !customBank.trim()) return setError('Informe o banco.');
    if (parseBRL(opening) === null) return setError('Saldo inicial inválido.');
    try {
      await save.mutateAsync(undefined);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <Modal title={account ? 'Editar conta' : `Nova conta ${environment}`} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Banco">
          {(id) => (
            <select
              id={id}
              value={bankChoice}
              onChange={(e) => {
                setBankChoice(e.target.value);
                const p = BANK_PRESETS.find((b) => b.bank === e.target.value);
                if (p) setColor(p.color);
              }}
            >
              {BANK_PRESETS.map((p) => (
                <option key={p.bank} value={p.bank}>
                  {p.bank}
                </option>
              ))}
              <option value="outro">Outro</option>
            </select>
          )}
        </Field>
        {bankChoice === 'outro' && (
          <Field label="Nome do banco">
            {(id) => (
              <input
                id={id}
                value={customBank}
                maxLength={60}
                onChange={(e) => setCustomBank(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="Nome da conta">
          {(id) => (
            <input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Cor">
          {(id) => (
            <input id={id} type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          )}
        </Field>
        <Field label="Saldo inicial (R$)">
          {(id) => (
            <input
              id={id}
              inputMode="decimal"
              value={opening}
              onChange={(e) => setOpening(e.target.value)}
            />
          )}
        </Field>
        <Field label="Data do saldo inicial">
          {(id) => (
            <input
              id={id}
              type="date"
              value={openingDate}
              onChange={(e) => setOpeningDate(e.target.value)}
            />
          )}
        </Field>
        {account && (
          <p className="muted small">
            Alterações no saldo inicial ficam registradas na auditoria. Para corrigir diferenças
            posteriores, prefira um ajuste de saldo.
          </p>
        )}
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
