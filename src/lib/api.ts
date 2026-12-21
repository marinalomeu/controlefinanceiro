// Acesso a dados pela API do Worker (/api). Toda regra financeira é validada no banco
// (RLS, constraints e triggers); o Worker executa cada operação em nome da usuária logada.
import { call } from './http';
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

export function listAccounts(): Promise<AccountWithBalance[]> {
  return call('listAccounts');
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
  await call('createAccount', input);
}

export async function updateAccount(
  id: string,
  patch: Partial<Omit<AccountInput, 'environment'>> & { archived_at?: string | null },
): Promise<void> {
  await call('updateAccount', { id, patch });
}

export function listCategories(): Promise<Category[]> {
  return call('listCategories');
}

export interface CategoryInput {
  environment: Environment;
  parent_id: string | null;
  name: string;
  color: string;
}

export async function createCategory(input: CategoryInput): Promise<void> {
  await call('createCategory', input);
}

export async function updateCategory(
  id: string,
  patch: { name?: string; color?: string; archived_at?: string | null },
): Promise<void> {
  await call('updateCategory', { id, patch });
}

export function listLedger(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<LedgerEntry[]> {
  return call('listLedger', params);
}

export function getStatement(
  accountId: string,
  from: IsoDate,
  to: IsoDate,
): Promise<{ openingBalance: Cents; entries: StatementEntry[] }> {
  return call('getStatement', { accountId, from, to });
}

export function getTransaction(id: string): Promise<Transaction> {
  return call('getTransaction', { id });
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
  await call('createRealizedTransaction', input);
}

export async function updateTransaction(
  id: string,
  patch: Partial<Omit<RealizedTransactionInput, 'id' | 'kind'>>,
): Promise<void> {
  await call('updateTransaction', { id, patch });
}

export async function deleteTransaction(id: string): Promise<void> {
  await call('deleteTransaction', { id });
}

export interface TransferInput {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  amount: Cents;
  transfer_date: IsoDate;
  description: string | null;
}

export function getTransfer(id: string): Promise<Transfer> {
  return call('getTransfer', { id });
}

export async function createTransfer(input: TransferInput): Promise<void> {
  await call('createTransfer', input);
}

export async function updateTransfer(
  id: string,
  patch: Partial<Omit<TransferInput, 'id'>>,
): Promise<void> {
  await call('updateTransfer', { id, patch });
}

export async function deleteTransfer(id: string): Promise<void> {
  await call('deleteTransfer', { id });
}

export interface AdjustmentInput {
  id: string;
  account_id: string;
  amount: Cents;
  adjustment_date: IsoDate;
  reason: string;
}

export async function createAdjustment(input: AdjustmentInput): Promise<void> {
  await call('createAdjustment', input);
}

export async function deleteAdjustment(id: string): Promise<void> {
  await call('deleteAdjustment', { id });
}

// ---------------------------------------------------------------------------
// Cartões
// ---------------------------------------------------------------------------

export function listCards(): Promise<Card[]> {
  return call('listCards');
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
  await call('createCard', input);
}

export async function updateCard(
  id: string,
  patch: Partial<Omit<CardInput, 'environment'>> & { archived_at?: string | null },
): Promise<void> {
  await call('updateCard', { id, patch });
}

export function listInvoices(params: {
  environment?: Environment;
  cardId?: string;
  fromMonth?: IsoDate;
}): Promise<InvoiceSummary[]> {
  return call('listInvoices', params);
}

export function listInstallments(invoiceId: string): Promise<CardInstallment[]> {
  return call('listInstallments', { invoiceId });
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

export function getPurchase(id: string): Promise<CardPurchase> {
  return call('getPurchase', { id });
}

export async function createPurchase(input: PurchaseInput): Promise<void> {
  await call('createPurchase', input);
}

export async function updatePurchase(
  id: string,
  patch: Partial<Omit<PurchaseInput, 'id'>>,
): Promise<void> {
  await call('updatePurchase', { id, patch });
}

export async function deletePurchase(id: string): Promise<void> {
  await call('deletePurchase', { id });
}

export interface PaymentInput {
  id: string;
  invoice_id: string;
  account_id: string;
  amount: Cents;
  payment_date: IsoDate;
}

export async function payInvoice(input: PaymentInput): Promise<void> {
  await call('payInvoice', input);
}

export async function updatePayment(
  id: string,
  patch: { account_id: string; amount: Cents; payment_date: IsoDate },
): Promise<void> {
  await call('updatePayment', { id, patch });
}

export async function undoPayment(id: string): Promise<void> {
  await call('undoPayment', { id });
}

/** Despesas por competência (conta + cartão) de um ambiente num período. */
export function listExpenses(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<ExpenseEntry[]> {
  return call('listExpenses', params);
}

// ---------------------------------------------------------------------------
// Planejamento
// ---------------------------------------------------------------------------

/** Gera (idempotente) as ocorrências de recorrências até a data. */
export async function generateOccurrences(until: IsoDate): Promise<void> {
  await call('generateOccurrences', { until });
}

/** Previsões (de qualquer status) com data prevista no período. */
export function listPlanned(params: {
  environment: Environment;
  from: IsoDate;
  to: IsoDate;
}): Promise<Transaction[]> {
  return call('listPlanned', params);
}

/** Pendências: previstos atrasados de um ambiente. */
export function listOverdue(environment: Environment, today: IsoDate): Promise<Transaction[]> {
  return call('listOverdue', { environment, today });
}

/** Receitas PJ realizadas com nota fiscal pendente. */
export function listPendingTaxInvoices(): Promise<Transaction[]> {
  return call('listPendingTaxInvoices');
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
  await call('createPlanned', input);
}

export async function updatePlanned(
  id: string,
  patch: Partial<Omit<PlannedInput, 'id' | 'kind'>>,
): Promise<void> {
  await call('updatePlanned', { id, patch });
}

export async function confirmPlanned(
  id: string,
  data: { account_id: string; actual_amount: Cents; actual_date: IsoDate },
): Promise<void> {
  await call('confirmPlanned', { id, ...data });
}

export async function setPlannedStatus(
  id: string,
  status: 'previsto' | 'cancelado',
): Promise<void> {
  await call('setPlannedStatus', { id, status });
}

export function listRecurrences(environment: Environment): Promise<RecurrenceRule[]> {
  return call('listRecurrences', { environment });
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

/** Cria a recorrência e gera as ocorrências até a data, na mesma transação. */
export async function createRecurrence(
  input: RecurrenceInput,
  generateUntil: IsoDate,
): Promise<void> {
  await call('createRecurrence', { rule: input, generateUntil });
}

export async function endRecurrence(ruleId: string, from: IsoDate): Promise<void> {
  await call('endRecurrence', { ruleId, from });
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
  await call('updateRecurrenceFrom', { transactionId, ...data });
}

export function getMonthOverview(
  environment: Environment,
  month: IsoDate,
  monthEnd: IsoDate,
): Promise<MonthOverview> {
  return call('getMonthOverview', { environment, month, monthEnd });
}

export function getCategoryStatus(
  environment: Environment,
  month: IsoDate,
): Promise<CategoryMonthStatus[]> {
  return call('getCategoryStatus', { environment, month });
}

export async function setCategoryBudget(params: {
  categoryId: string;
  month: IsoDate;
  amount: Cents | null;
  scope: 'mes' | 'futuros';
}): Promise<void> {
  await call('setCategoryBudget', params);
}

// ---------------------------------------------------------------------------
// Reservas, metas e desejos
// ---------------------------------------------------------------------------

export function listReserveMovements(
  filter: { accountId: string } | { goalId: string },
): Promise<ReserveMovement[]> {
  return call('listReserveMovements', filter);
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
  await call('createReserveMovement', input);
}

export async function updateReserveMovement(
  id: string,
  patch: { amount: Cents; movement_date: IsoDate; reason: string | null },
): Promise<void> {
  await call('updateReserveMovement', { id, patch });
}

export async function deleteReserveMovement(id: string): Promise<void> {
  await call('deleteReserveMovement', { id });
}

export function listGoals(environment: Environment): Promise<GoalProgress[]> {
  return call('listGoals', { environment });
}

export interface GoalInput {
  id: string;
  environment: Environment;
  title: string;
  target_amount: Cents;
  account_id: string | null;
}

export async function createGoal(input: GoalInput): Promise<void> {
  await call('createGoal', input);
}

export async function updateGoal(
  id: string,
  patch: { title?: string; target_amount?: Cents; archived_at?: string | null },
): Promise<void> {
  await call('updateGoal', { id, patch });
}

export async function deleteGoal(id: string): Promise<void> {
  await call('deleteGoal', { id });
}

export function listWishes(environment: Environment): Promise<Wish[]> {
  return call('listWishes', { environment });
}

export interface WishInput {
  id: string;
  environment: Environment;
  title: string;
  target_amount: Cents | null;
  notes: string | null;
}

export async function createWish(input: WishInput): Promise<void> {
  await call('createWish', input);
}

export async function updateWish(
  id: string,
  patch: { title: string; target_amount: Cents | null; notes: string | null },
): Promise<void> {
  await call('updateWish', { id, patch });
}

export async function deleteWish(id: string): Promise<void> {
  await call('deleteWish', { id });
}

export async function convertWishToGoal(params: {
  wishId: string;
  goalId: string;
  title: string;
  target: Cents;
  accountId: string | null;
}): Promise<void> {
  await call('convertWishToGoal', params);
}
