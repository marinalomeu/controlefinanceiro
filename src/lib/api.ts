// Acesso a dados. Toda regra financeira é validada no banco (RLS, constraints e triggers).
import { supabase } from './supabase';
import { AppError } from './errors';
import type { Cents } from '../domain/money';
import type { IsoDate } from '../domain/dates';
import type {
  GoalProgress,
  ReserveKind,
  ReserveMovement,
  Wish,
  CategoryMonthStatus,
  MonthOverview,
  RecurrenceFrequency,
  RecurrenceRule,
  TransactionKind,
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

// ---------------------------------------------------------------------------
// Planejamento
// ---------------------------------------------------------------------------

const TRANSACTION_COLUMNS =
  'id, environment, account_id, kind, category_id, description, payment_method, status, planned_amount, planned_date, actual_amount, actual_date, invoice_tax_status, deleted_at, recurrence_id, occurrence_date, is_estimate';

/** Gera (idempotente) as ocorrências de recorrências até a data. */
export async function generateOccurrences(until: IsoDate): Promise<void> {
  check(await db().rpc('generate_occurrences', { p_until: until }));
}

/** Previsões (de qualquer status) com data prevista no período. */
export async function listPlanned(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<Transaction[]> {
  return check<Transaction[]>(
    await db()
      .from('transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('environment', params.environment)
      .is('deleted_at', null)
      .gte('planned_date', params.from)
      .lte('planned_date', params.to)
      .order('planned_date'),
  );
}

/** Pendências: previstos atrasados de um ambiente. */
export async function listOverdue(
  environment: Environment,
  today: IsoDate,
): Promise<Transaction[]> {
  return check<Transaction[]>(
    await db()
      .from('transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('environment', environment)
      .eq('status', 'previsto')
      .is('deleted_at', null)
      .lt('planned_date', today)
      .order('planned_date'),
  );
}

/** Receitas PJ realizadas com nota fiscal pendente. */
export async function listPendingTaxInvoices(): Promise<Transaction[]> {
  return check<Transaction[]>(
    await db()
      .from('transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('environment', 'PJ')
      .eq('kind', 'receita')
      .eq('status', 'realizado')
      .eq('invoice_tax_status', 'pendente')
      .is('deleted_at', null)
      .order('actual_date'),
  );
}

export interface PlannedInput {
  id: string;
  account_id: string;
  kind: TransactionKind;
  category_id: string | null;
  description: string;
  payment_method: PaymentMethod | null;
  planned_amount: Cents;
  planned_date: IsoDate;
  is_estimate: boolean;
  invoice_tax_status?: InvoiceTaxStatus;
}

export async function createPlanned(input: PlannedInput): Promise<void> {
  checkInsert(
    await db()
      .from('transactions')
      .insert({ ...input, status: 'previsto' }),
  );
}

export async function updatePlanned(
  id: string,
  patch: Partial<Omit<PlannedInput, 'id' | 'kind'>>,
): Promise<void> {
  check(await db().from('transactions').update(patch).eq('id', id));
}

export async function confirmPlanned(
  id: string,
  data: { account_id: string; actual_amount: Cents; actual_date: IsoDate },
): Promise<void> {
  check(
    await db()
      .from('transactions')
      .update({ ...data, status: 'realizado' })
      .eq('id', id),
  );
}

export async function setPlannedStatus(
  id: string,
  status: 'previsto' | 'cancelado',
): Promise<void> {
  const patch =
    status === 'previsto' ? { status, actual_amount: null, actual_date: null } : { status };
  check(await db().from('transactions').update(patch).eq('id', id));
}

export async function listRecurrences(environment: Environment): Promise<RecurrenceRule[]> {
  return check<RecurrenceRule[]>(
    await db()
      .from('recurrence_rules')
      .select(
        'id, environment, account_id, kind, category_id, description, payment_method, amount, is_estimate, frequency, start_date, end_date',
      )
      .eq('environment', environment)
      .order('description'),
  );
}

export interface RecurrenceInput {
  id: string;
  account_id: string;
  kind: TransactionKind;
  category_id: string | null;
  description: string;
  payment_method: PaymentMethod | null;
  amount: Cents;
  is_estimate: boolean;
  frequency: RecurrenceFrequency;
  start_date: IsoDate;
  end_date: IsoDate | null;
}

export async function createRecurrence(
  input: RecurrenceInput,
  generateUntil: IsoDate,
): Promise<void> {
  checkInsert(await db().from('recurrence_rules').insert(input));
  await generateOccurrences(generateUntil);
}

export async function endRecurrence(ruleId: string, from: IsoDate): Promise<void> {
  check(await db().rpc('end_recurrence', { p_rule_id: ruleId, p_from: from }));
}

export async function updateRecurrenceFrom(
  transactionId: string,
  data: {
    account_id: string;
    category_id: string | null;
    description: string;
    payment_method: PaymentMethod | null;
    amount: Cents;
    is_estimate: boolean;
    start_date: IsoDate;
  },
): Promise<void> {
  check(
    await db().rpc('update_recurrence_from', {
      p_transaction_id: transactionId,
      p_account_id: data.account_id,
      p_category_id: data.category_id,
      p_description: data.description,
      p_payment_method: data.payment_method,
      p_amount: data.amount,
      p_is_estimate: data.is_estimate,
      p_start_date: data.start_date,
    }),
  );
}

export async function getMonthOverview(
  environment: Environment,
  month: IsoDate,
  monthEnd: IsoDate,
): Promise<MonthOverview> {
  await generateOccurrences(monthEnd);
  const rows = check<MonthOverview[]>(
    await db().rpc('month_overview', { p_environment: environment, p_month: month }),
  );
  return rows[0]!;
}

export async function getCategoryStatus(
  environment: Environment,
  month: IsoDate,
): Promise<CategoryMonthStatus[]> {
  return check<CategoryMonthStatus[]>(
    await db().rpc('category_month_status', { p_environment: environment, p_month: month }),
  );
}

export async function setCategoryBudget(params: {
  categoryId: string;
  month: IsoDate;
  amount: Cents | null;
  scope: 'mes' | 'futuros';
}): Promise<void> {
  check(
    await db().rpc('set_category_budget', {
      p_category_id: params.categoryId,
      p_month: params.month,
      p_amount: params.amount,
      p_scope: params.scope,
    }),
  );
}

// ---------------------------------------------------------------------------
// Reservas, metas e desejos
// ---------------------------------------------------------------------------
const RESERVE_COLUMNS = 'id, environment, account_id, goal_id, kind, amount, movement_date, reason';

export async function listReserveMovements(
  filter: { accountId: string } | { goalId: string },
): Promise<ReserveMovement[]> {
  const query = db().from('reserve_movements').select(RESERVE_COLUMNS).is('deleted_at', null);
  const filtered =
    'accountId' in filter
      ? query.eq('account_id', filter.accountId)
      : query.eq('goal_id', filter.goalId);
  return check<ReserveMovement[]>(
    await filtered.order('movement_date', { ascending: false }).order('created_at', {
      ascending: false,
    }),
  );
}

export interface ReserveMovementInput {
  id: string;
  account_id: string | null;
  goal_id: string | null;
  kind: ReserveKind;
  amount: Cents;
  movement_date: IsoDate;
  reason: string | null;
}

export async function createReserveMovement(input: ReserveMovementInput): Promise<void> {
  checkInsert(await db().from('reserve_movements').insert(input));
}

export async function updateReserveMovement(
  id: string,
  patch: { amount: Cents; movement_date: IsoDate; reason: string | null },
): Promise<void> {
  check(await db().from('reserve_movements').update(patch).eq('id', id));
}

export async function deleteReserveMovement(id: string): Promise<void> {
  check(
    await db()
      .from('reserve_movements')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id),
  );
}

export async function listGoals(environment: Environment): Promise<GoalProgress[]> {
  return check<GoalProgress[]>(
    await db()
      .from('goal_progress')
      .select(
        'goal_id, environment, title, target_amount, account_id, archived_at, saved_amount, remaining_amount',
      )
      .eq('environment', environment)
      .order('created_at'),
  );
}

export interface GoalInput {
  id: string;
  environment: Environment;
  title: string;
  target_amount: Cents;
  account_id: string | null;
}

export async function createGoal(input: GoalInput): Promise<void> {
  checkInsert(await db().from('goals').insert(input));
}

export async function updateGoal(
  id: string,
  patch: { title?: string; target_amount?: Cents; archived_at?: string | null },
): Promise<void> {
  check(await db().from('goals').update(patch).eq('id', id));
}

export async function deleteGoal(id: string): Promise<void> {
  check(await db().from('goals').update({ deleted_at: new Date().toISOString() }).eq('id', id));
}

export async function listWishes(environment: Environment): Promise<Wish[]> {
  return check<Wish[]>(
    await db()
      .from('wishes')
      .select('id, environment, title, target_amount, notes, converted_goal_id')
      .eq('environment', environment)
      .is('deleted_at', null)
      .order('created_at'),
  );
}

export interface WishInput {
  id: string;
  environment: Environment;
  title: string;
  target_amount: Cents | null;
  notes: string | null;
}

export async function createWish(input: WishInput): Promise<void> {
  checkInsert(await db().from('wishes').insert(input));
}

export async function updateWish(
  id: string,
  patch: { title: string; target_amount: Cents | null; notes: string | null },
): Promise<void> {
  check(await db().from('wishes').update(patch).eq('id', id));
}

export async function deleteWish(id: string): Promise<void> {
  check(await db().from('wishes').update({ deleted_at: new Date().toISOString() }).eq('id', id));
}

export async function convertWishToGoal(params: {
  wishId: string;
  goalId: string;
  title: string;
  target: Cents;
  accountId: string | null;
}): Promise<void> {
  check(
    await db().rpc('convert_wish_to_goal', {
      p_wish_id: params.wishId,
      p_goal_id: params.goalId,
      p_title: params.title,
      p_target: params.target,
      p_account_id: params.accountId,
    }),
  );
}
