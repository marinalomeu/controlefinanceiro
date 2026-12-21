// Acesso a dados. Toda regra financeira é validada no banco (RLS, constraints e triggers).
import { supabase } from './supabase';
import { AppError } from './errors';
import type { Cents } from '../domain/money';
import type { IsoDate } from '../domain/dates';
import type {
  Card,
  CardInstallment,
  CardPurchase,
  ExpenseEntry,
  InvoiceSummary,
  Account,
  AccountBalance,
  AccountWithBalance,
  Category,
  Environment,
  InvoiceTaxStatus,
  LedgerEntry,
  PaymentMethod,
  StatementEntry,
  Transaction,
  Transfer,
} from './types';

function db() {
  if (!supabase) throw new AppError('Aplicação sem configuração do banco.');
  return supabase;
}

function check<T>(result: { data: T | null; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data as T;
}

/**
 * Inserções usam id gerado no cliente. Se um reenvio (rede instável, duplo clique) encontrar
 * a própria chave primária já gravada, a operação anterior teve sucesso: não duplicar.
 */
function checkInsert(result: { error: unknown }): void {
  const e = result.error as { code?: string; message?: string } | null;
  if (e && e.code === '23505' && e.message?.includes('_pkey')) return;
  if (e) throw e;
}

const ACCOUNT_COLUMNS =
  'id, environment, bank, name, color, opening_balance, opening_date, archived_at';

export async function listAccounts(): Promise<AccountWithBalance[]> {
  const [accounts, balances] = await Promise.all([
    db().from('accounts').select(ACCOUNT_COLUMNS).order('name'),
    db()
      .from('account_balances')
      .select('account_id, total_balance, reserved_balance, available_balance'),
  ]);
  const byId = new Map(check<AccountBalance[]>(balances).map((b) => [b.account_id, b] as const));
  return check<Account[]>(accounts).map((a) => {
    const b = byId.get(a.id);
    return {
      ...a,
      total_balance: b?.total_balance ?? 0,
      reserved_balance: b?.reserved_balance ?? 0,
      available_balance: b?.available_balance ?? 0,
    };
  });
}

export interface AccountInput {
  environment: Environment;
  bank: string;
  name: string;
  color: string;
  opening_balance: Cents;
  opening_date: IsoDate;
}

export async function createAccount(input: AccountInput): Promise<void> {
  check(await db().from('accounts').insert(input));
}

export async function updateAccount(
  id: string,
  patch: Partial<Omit<AccountInput, 'environment'>> & { archived_at?: string | null },
): Promise<void> {
  check(await db().from('accounts').update(patch).eq('id', id));
}

export async function listCategories(): Promise<Category[]> {
  return check<Category[]>(
    await db()
      .from('categories')
      .select('id, environment, parent_id, name, color, archived_at')
      .order('name'),
  );
}

export interface CategoryInput {
  environment: Environment;
  parent_id: string | null;
  name: string;
  color: string;
}

export async function createCategory(input: CategoryInput): Promise<void> {
  check(await db().from('categories').insert(input));
}

export async function updateCategory(
  id: string,
  patch: { name?: string; color?: string; archived_at?: string | null },
): Promise<void> {
  check(await db().from('categories').update(patch).eq('id', id));
}

export async function listLedger(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<LedgerEntry[]> {
  return check<LedgerEntry[]>(
    await db()
      .from('ledger_entries')
      .select(
        'account_id, environment, entry_date, source, source_id, amount, description, category_id, payment_method, counterpart_account_id',
      )
      .eq('environment', params.environment)
      .neq('source', 'saldo_inicial')
      .gte('entry_date', params.from)
      .lte('entry_date', params.to)
      .order('entry_date', { ascending: false }),
  );
}

export async function getStatement(
  accountId: string,
  from: IsoDate,
  to: IsoDate,
): Promise<{ openingBalance: Cents; entries: StatementEntry[] }> {
  const [opening, entries] = await Promise.all([
    db().rpc('account_balance_before', { p_account_id: accountId, p_date: from }),
    db().rpc('account_statement', { p_account_id: accountId, p_from: from, p_to: to }),
  ]);
  return {
    openingBalance: check<Cents>(opening),
    entries: check<StatementEntry[]>(entries),
  };
}

export async function getTransaction(id: string): Promise<Transaction> {
  return check<Transaction>(await db().from('transactions').select('*').eq('id', id).single());
}

export interface RealizedTransactionInput {
  id: string;
  account_id: string;
  kind: 'receita' | 'despesa';
  category_id: string | null;
  description: string;
  payment_method: PaymentMethod | null;
  actual_amount: Cents;
  actual_date: IsoDate;
  invoice_tax_status?: InvoiceTaxStatus;
}

export async function createRealizedTransaction(input: RealizedTransactionInput): Promise<void> {
  checkInsert(
    await db()
      .from('transactions')
      .insert({ ...input, status: 'realizado' }),
  );
}

export async function updateTransaction(
  id: string,
  patch: Partial<Omit<RealizedTransactionInput, 'id' | 'kind'>>,
): Promise<void> {
  check(await db().from('transactions').update(patch).eq('id', id));
}

export async function deleteTransaction(id: string): Promise<void> {
  check(
    await db().from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', id),
  );
}

export interface TransferInput {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  amount: Cents;
  transfer_date: IsoDate;
  description: string | null;
}

export async function getTransfer(id: string): Promise<Transfer> {
  return check<Transfer>(await db().from('transfers').select('*').eq('id', id).single());
}

export async function createTransfer(input: TransferInput): Promise<void> {
  checkInsert(await db().from('transfers').insert(input));
}

export async function updateTransfer(
  id: string,
  patch: Partial<Omit<TransferInput, 'id'>>,
): Promise<void> {
  check(await db().from('transfers').update(patch).eq('id', id));
}

export async function deleteTransfer(id: string): Promise<void> {
  check(await db().from('transfers').update({ deleted_at: new Date().toISOString() }).eq('id', id));
}

export interface AdjustmentInput {
  id: string;
  account_id: string;
  amount: Cents;
  adjustment_date: IsoDate;
  reason: string;
}

export async function createAdjustment(input: AdjustmentInput): Promise<void> {
  checkInsert(await db().from('balance_adjustments').insert(input));
}

export async function deleteAdjustment(id: string): Promise<void> {
  check(
    await db()
      .from('balance_adjustments')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id),
  );
}

// ---------------------------------------------------------------------------
// Cartões
// ---------------------------------------------------------------------------

export async function listCards(): Promise<Card[]> {
  return check<Card[]>(
    await db()
      .from('cards')
      .select('id, environment, name, bank, color, closing_day, due_day, archived_at')
      .order('name'),
  );
}

export interface CardInput {
  environment: Environment;
  name: string;
  bank: string;
  color: string;
  closing_day: number;
  due_day: number;
}

export async function createCard(input: CardInput): Promise<void> {
  check(await db().from('cards').insert(input));
}

export async function updateCard(
  id: string,
  patch: Partial<Omit<CardInput, 'environment'>> & { archived_at?: string | null },
): Promise<void> {
  check(await db().from('cards').update(patch).eq('id', id));
}

const INVOICE_COLUMNS =
  'invoice_id, environment, card_id, reference_month, closing_date, due_date, total_amount, items, payment_id, paid_amount, payment_date, payment_account_id, status';

export async function listInvoices(params: {
  environment?: Environment;
  cardId?: string;
  fromMonth?: IsoDate;
}): Promise<InvoiceSummary[]> {
  let query = db().from('invoice_summaries').select(INVOICE_COLUMNS);
  if (params.environment) query = query.eq('environment', params.environment);
  if (params.cardId) query = query.eq('card_id', params.cardId);
  if (params.fromMonth) query = query.gte('reference_month', params.fromMonth);
  return check<InvoiceSummary[]>(await query.order('reference_month', { ascending: false }));
}

export async function listInstallments(invoiceId: string): Promise<CardInstallment[]> {
  return check<CardInstallment[]>(
    await db()
      .from('card_installments')
      .select(
        'purchase_id, invoice_id, number, installments, amount, description, category_id, purchase_date, purchase_amount',
      )
      .eq('invoice_id', invoiceId)
      .order('purchase_date'),
  );
}

export interface PurchaseInput {
  id: string;
  card_id: string;
  category_id: string;
  description: string;
  purchase_date: IsoDate;
  amount: Cents;
  installments: number;
}

export async function getPurchase(id: string): Promise<CardPurchase> {
  return check<CardPurchase>(await db().from('card_purchases').select('*').eq('id', id).single());
}

export async function createPurchase(input: PurchaseInput): Promise<void> {
  checkInsert(await db().from('card_purchases').insert(input));
}

export async function updatePurchase(
  id: string,
  patch: Partial<Omit<PurchaseInput, 'id'>>,
): Promise<void> {
  check(await db().from('card_purchases').update(patch).eq('id', id));
}

export async function deletePurchase(id: string): Promise<void> {
  check(
    await db().from('card_purchases').update({ deleted_at: new Date().toISOString() }).eq('id', id),
  );
}

export interface PaymentInput {
  id: string;
  invoice_id: string;
  account_id: string;
  amount: Cents;
  payment_date: IsoDate;
}

export async function payInvoice(input: PaymentInput): Promise<void> {
  checkInsert(await db().from('invoice_payments').insert(input));
}

export async function updatePayment(
  id: string,
  patch: { account_id: string; amount: Cents; payment_date: IsoDate },
): Promise<void> {
  check(await db().from('invoice_payments').update(patch).eq('id', id));
}

export async function undoPayment(id: string): Promise<void> {
  check(
    await db()
      .from('invoice_payments')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id),
  );
}

/** Despesas por competência (conta + cartão) de um ambiente num período. */
export async function listExpenses(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<ExpenseEntry[]> {
  return check<ExpenseEntry[]>(
    await db()
      .from('expense_entries')
      .select(
        'environment, entry_date, source, source_id, amount, description, category_id, payment_method, account_id, card_id, installments',
      )
      .eq('environment', params.environment)
      .gte('entry_date', params.from)
      .lte('entry_date', params.to)
      .order('entry_date', { ascending: false }),
  );
}
