import { useEffect, useState, type FormEvent } from 'react';
import { formatAmountInput, formatBRL, parseBRL, splitCents } from '../../domain/money';
import { todayInSaoPaulo } from '../../domain/dates';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useAccounts, useCards, useCategories, useFinanceMutation } from '../../lib/queries';
import {
  PAYMENT_METHOD_LABEL,
  TAX_STATUS_LABEL,
  type Environment,
  type InvoiceTaxStatus,
  type PaymentMethod,
} from '../../lib/types';
import { Loading, ErrorState } from '../../ui/states';
import { categoryOptions } from '../categories/categoryOptions';
import type { EntryMode, EntryRequest } from './EntryContext';
import { Field } from '../../ui/Field';

const METHODS: PaymentMethod[] = ['pix', 'debito', 'credito', 'outros'];
const MAX_INSTALLMENTS = 48;
const MODE_LABEL: Record<EntryMode, string> = {
  despesa: 'Despesa',
  receita: 'Receita',
  transferencia: 'Transferência',
};

interface FormState {
  mode: EntryMode;
  environment: Environment;
  amount: string;
  description: string;
  categoryId: string;
  method: PaymentMethod;
  accountId: string;
  destinationId: string;
  date: string;
  taxStatus: InvoiceTaxStatus;
  cardId: string;
  installments: string;
}

export function EntryForm({ request, onDone }: { request: EntryRequest; onDone: () => void }) {
  const accounts = useAccounts();
  const categories = useCategories();
  const cards = useCards();
  const editing = request.edit;
  const [id] = useState(() => editing?.id ?? crypto.randomUUID());
  const [form, setForm] = useState<FormState>({
    mode: request.mode ?? 'despesa',
    environment: request.environment ?? 'PF',
    amount: '',
    description: '',
    categoryId: '',
    method: request.cardId ? 'credito' : 'pix',
    accountId: request.accountId ?? '',
    destinationId: '',
    date: todayInSaoPaulo(),
    taxStatus: 'pendente',
    cardId: request.cardId ?? '',
    installments: '1',
  });
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editing));
  const [error, setError] = useState<string | null>(null);

  // Carrega o registro em edição.
  useEffect(() => {
    if (!editing) return;
    let active = true;
    (async () => {
      try {
        if (editing.kind === 'transaction') {
          const t = await api.getTransaction(editing.id);
          if (!active) return;
          setForm((f) => ({
            ...f,
            mode: t.kind,
            environment: t.environment,
            amount: formatAmountInput(t.actual_amount ?? 0),
            description: t.description,
            categoryId: t.category_id ?? '',
            method: t.payment_method ?? 'pix',
            accountId: t.account_id,
            date: t.actual_date ?? f.date,
            taxStatus: t.invoice_tax_status ?? 'pendente',
          }));
        } else if (editing.kind === 'purchase') {
          const p = await api.getPurchase(editing.id);
          if (!active) return;
          setForm((f) => ({
            ...f,
            mode: 'despesa',
            environment: p.environment,
            amount: formatAmountInput(p.amount),
            description: p.description,
            categoryId: p.category_id,
            method: 'credito',
            cardId: p.card_id,
            installments: String(p.installments),
            date: p.purchase_date,
          }));
        } else {
          const t = await api.getTransfer(editing.id);
          if (!active) return;
          setForm((f) => ({
            ...f,
            mode: 'transferencia',
            amount: formatAmountInput(t.amount),
            description: t.description ?? '',
            accountId: t.source_account_id,
            destinationId: t.destination_account_id,
            date: t.transfer_date,
          }));
        }
      } catch (e) {
        if (active) setError(toUserMessage(e));
      } finally {
        if (active) setLoadingEdit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [editing]);

  const mutation = useFinanceMutation(async (f: FormState) => {
    const amount = parseBRL(f.amount);
    if (amount === null || amount <= 0) throw new Error('valor');
    if (f.mode === 'transferencia') {
      const input = {
        source_account_id: f.accountId,
        destination_account_id: f.destinationId,
        amount,
        transfer_date: f.date,
        description: f.description.trim() || null,
      };
      if (editing) await api.updateTransfer(id, input);
      else await api.createTransfer({ id, ...input });
      return;
    }
    const isExpense = f.mode === 'despesa';
    if (isExpense && f.method === 'credito') {
      const purchase = {
        card_id: f.cardId,
        category_id: f.categoryId,
        description: f.description.trim(),
        purchase_date: f.date,
        amount,
        installments: Number(f.installments),
      };
      if (editing) await api.updatePurchase(id, purchase);
      else await api.createPurchase({ id, ...purchase });
      return;
    }
    const input = {
      account_id: f.accountId,
      category_id: isExpense ? f.categoryId : null,
      description: f.description.trim(),
      payment_method: isExpense ? f.method : null,
      actual_amount: amount,
      actual_date: f.date,
      ...(f.mode === 'receita' && f.environment === 'PJ'
        ? { invoice_tax_status: f.taxStatus }
        : {}),
    };
    if (editing) await api.updateTransaction(id, input);
    else await api.createRealizedTransaction({ id, kind: f.mode, ...input });
  });

  if (accounts.isPending || categories.isPending || cards.isPending || loadingEdit)
    return <Loading />;
  if (cards.isError) return <ErrorState error={cards.error} onRetry={cards.refetch} />;
  if (accounts.isError) return <ErrorState error={accounts.error} onRetry={accounts.refetch} />;
  if (categories.isError)
    return <ErrorState error={categories.error} onRetry={categories.refetch} />;

  const activeAccounts = accounts.data.filter(
    (a) => !a.archived_at || a.id === form.accountId || a.id === form.destinationId,
  );
  const envAccounts = activeAccounts.filter((a) => a.environment === form.environment);
  const catOptions = categoryOptions(categories.data, form.environment);
  const isTransfer = form.mode === 'transferencia';
  const isCredit = form.mode === 'despesa' && form.method === 'credito';
  const envCards = cards.data.filter(
    (c) => c.environment === form.environment && (!c.archived_at || c.id === form.cardId),
  );
  // Na edição, despesa de conta e compra no cartão não se convertem uma na outra.
  const methods = !editing
    ? METHODS
    : editing.kind === 'purchase'
      ? (['credito'] as PaymentMethod[])
      : METHODS.filter((m) => m !== 'credito');
  const accountChoices = isTransfer ? activeAccounts : envAccounts;
  // Com uma única conta no ambiente, ela já vem escolhida.
  let effective: FormState = form;
  if (!form.accountId && !isTransfer && envAccounts.length === 1) {
    effective = { ...effective, accountId: envAccounts[0]!.id };
  }
  if (!form.cardId && isCredit && envCards.length === 1) {
    effective = { ...effective, cardId: envCards[0]!.id };
  }
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function validate(form: FormState): string | null {
    const amount = parseBRL(form.amount);
    if (amount === null || amount <= 0) return 'Informe um valor válido (ex.: 1.234,56).';
    const credit = form.mode === 'despesa' && form.method === 'credito';
    if (credit) {
      const n = Number(form.installments);
      if (!form.cardId) return 'Escolha o cartão.';
      if (!Number.isInteger(n) || n < 1 || n > MAX_INSTALLMENTS) return 'Parcelas inválidas.';
      if (n > amount) return 'Valor menor que o número de parcelas.';
    } else if (!form.accountId) return 'Escolha a conta.';
    if (form.date > todayInSaoPaulo()) return 'A data não pode ser futura.';
    if (isTransfer) {
      if (!form.destinationId) return 'Escolha a conta de destino.';
      if (form.destinationId === form.accountId) return 'Escolha contas diferentes.';
      return null;
    }
    if (!form.description.trim()) {
      return form.mode === 'receita' ? 'Informe a origem.' : 'Informe a descrição.';
    }
    if (form.mode === 'despesa' && !form.categoryId) return 'Escolha a categoria.';
    return null;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const problem = validate(effective);
    setError(problem);
    if (problem) return;
    try {
      await mutation.mutateAsync(effective);
      onDone();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      {!editing && (
        <div className="segmented" role="radiogroup" aria-label="Tipo de lançamento">
          {(Object.keys(MODE_LABEL) as EntryMode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={form.mode === m}
              className={form.mode === m ? 'active' : ''}
              onClick={() => set('mode', m)}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
      )}

      {!isTransfer && !editing && (
        <div className="segmented small" role="radiogroup" aria-label="Ambiente">
          {(['PF', 'PJ'] as Environment[]).map((env) => (
            <button
              key={env}
              type="button"
              role="radio"
              aria-checked={form.environment === env}
              className={form.environment === env ? 'active' : ''}
              onClick={() =>
                setForm((f) => ({ ...f, environment: env, accountId: '', categoryId: '' }))
              }
            >
              {env}
            </button>
          ))}
        </div>
      )}

      <Field label="Valor (R$)">
        {(id) => (
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={form.amount}
            onChange={(e) => set('amount', e.target.value)}
          />
        )}
      </Field>

      {!isTransfer && (
        <Field label={form.mode === 'receita' ? 'Origem' : 'Descrição'}>
          {(id) => (
            <input
              id={id}
              value={form.description}
              maxLength={140}
              onChange={(e) => set('description', e.target.value)}
            />
          )}
        </Field>
      )}

      {form.mode === 'despesa' && (
        <>
          <Field label="Categoria">
            {(id) => (
              <select
                id={id}
                value={form.categoryId}
                onChange={(e) => set('categoryId', e.target.value)}
              >
                <option value="">Selecione…</option>
                {catOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <fieldset className="field">
            <legend>Forma de pagamento</legend>
            <div className="segmented small">
              {methods.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={form.method === m}
                  className={form.method === m ? 'active' : ''}
                  onClick={() => set('method', m)}
                >
                  {PAYMENT_METHOD_LABEL[m]}
                </button>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {isCredit ? (
        <>
          <Field label="Cartão">
            {(id) => (
              <select
                id={id}
                value={effective.cardId}
                onChange={(e) => set('cardId', e.target.value)}
              >
                <option value="">Selecione…</option>
                {envCards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Parcelas">
            {(id) => (
              <select
                id={id}
                value={form.installments}
                onChange={(e) => set('installments', e.target.value)}
              >
                {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => String(i + 1)).map((n) => (
                  <option key={n} value={n}>
                    {n === '1' ? 'À vista' : `${n}x`}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <InstallmentPreview amount={form.amount} installments={Number(form.installments)} />
          {envCards.length === 0 && (
            <p className="muted">Cadastre um cartão {form.environment} em Configurações.</p>
          )}
        </>
      ) : (
        <Field label={isTransfer ? 'De' : 'Conta'}>
          {(id) => (
            <select
              id={id}
              value={effective.accountId}
              onChange={(e) => set('accountId', e.target.value)}
            >
              <option value="">Selecione…</option>
              {accountChoices.map((a) => (
                <option key={a.id} value={a.id}>
                  {isTransfer ? `${a.environment} · ${a.name}` : a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}

      {isTransfer && (
        <>
          <Field label="Para">
            {(id) => (
              <select
                id={id}
                value={form.destinationId}
                onChange={(e) => set('destinationId', e.target.value)}
              >
                <option value="">Selecione…</option>
                {activeAccounts
                  .filter((a) => a.id !== form.accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {`${a.environment} · ${a.name}`}
                    </option>
                  ))}
              </select>
            )}
          </Field>
          <Field label="Descrição (opcional)">
            {(id) => (
              <input
                id={id}
                value={form.description}
                maxLength={140}
                onChange={(e) => set('description', e.target.value)}
              />
            )}
          </Field>
        </>
      )}

      {form.mode === 'receita' && form.environment === 'PJ' && (
        <Field label="Nota fiscal">
          {(id) => (
            <select
              id={id}
              value={form.taxStatus}
              onChange={(e) => set('taxStatus', e.target.value as InvoiceTaxStatus)}
            >
              {(Object.keys(TAX_STATUS_LABEL) as InvoiceTaxStatus[]).map((s) => (
                <option key={s} value={s}>
                  {TAX_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}

      <Field label={isCredit ? 'Data da compra' : 'Data'}>
        {(id) => (
          <input
            id={id}
            type="date"
            value={form.date}
            max={todayInSaoPaulo()}
            onChange={(e) => set('date', e.target.value)}
          />
        )}
      </Field>

      {!isCredit && accountChoices.length === 0 && (
        <p className="muted">Cadastre uma conta em Configurações para lançar.</p>
      )}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button ghost" onClick={onDone}>
          Cancelar
        </button>
        <button className="button primary" type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Salvando…' : editing ? 'Salvar alterações' : 'Lançar'}
        </button>
      </div>
    </form>
  );
}

function InstallmentPreview({ amount, installments }: { amount: string; installments: number }) {
  const cents = parseBRL(amount);
  if (cents === null || cents <= 0 || installments < 2 || installments > cents) return null;
  const parts = splitCents(cents, installments);
  const first = parts[0]!;
  const rest = parts[parts.length - 1]!;
  return (
    <p className="muted small" aria-live="polite">
      {first === rest
        ? `${installments}x de ${formatBRL(first)}`
        : `1x de ${formatBRL(first)} + ${installments - 1}x de ${formatBRL(rest)}`}
      . A compra entra inteira na categoria deste mês; as parcelas vão para as faturas.
    </p>
  );
}
