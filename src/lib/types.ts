import type { Cents } from '../domain/money';
import type { IsoDate } from '../domain/dates';

export type Environment = 'PF' | 'PJ';
export type TransactionKind = 'receita' | 'despesa';
export type TransactionStatus = 'previsto' | 'realizado' | 'cancelado';
export type PaymentMethod = 'pix' | 'debito' | 'credito' | 'outros';
export type InvoiceTaxStatus = 'nao_aplica' | 'pendente' | 'emitida';
export type LedgerSource =
  | 'saldo_inicial'
  | 'receita'
  | 'despesa'
  | 'transferencia_saida'
  | 'transferencia_entrada'
  | 'ajuste'
  | 'pagamento_fatura'
  | 'rendimento';
export type InvoiceStatus = 'aberta' | 'fechada' | 'vencida' | 'paga';

export interface Account {
  id: string;
  environment: Environment;
  bank: string;
  name: string;
  color: string;
  opening_balance: Cents;
  opening_date: IsoDate;
  archived_at: string | null;
}

export interface AccountBalance {
  account_id: string;
  total_balance: Cents;
  reserved_balance: Cents;
  available_balance: Cents;
}

export type AccountWithBalance = Account & Omit<AccountBalance, 'account_id'>;

export interface Category {
  id: string;
  environment: Environment;
  parent_id: string | null;
  name: string;
  color: string;
  archived_at: string | null;
}

export type RecurrenceFrequency = 'mensal' | 'anual';
export type BudgetLevel = 'sem_limite' | 'ok' | 'atencao' | 'excedido';

export interface Transaction {
  id: string;
  environment: Environment;
  account_id: string;
  kind: TransactionKind;
  category_id: string | null;
  description: string;
  payment_method: PaymentMethod | null;
  status: TransactionStatus;
  planned_amount: Cents | null;
  planned_date: IsoDate | null;
  actual_amount: Cents | null;
  actual_date: IsoDate | null;
  invoice_tax_status: InvoiceTaxStatus | null;
  deleted_at: string | null;
  recurrence_id?: string | null;
  occurrence_date?: IsoDate | null;
  is_estimate?: boolean;
}

export interface Transfer {
  id: string;
  source_account_id: string;
  destination_account_id: string;
  amount: Cents;
  transfer_date: IsoDate;
  description: string | null;
  deleted_at: string | null;
}

export interface LedgerEntry {
  account_id: string;
  environment: Environment;
  entry_date: IsoDate;
  source: LedgerSource;
  source_id: string;
  amount: Cents;
  description: string;
  category_id: string | null;
  payment_method: PaymentMethod | null;
  counterpart_account_id: string | null;
}

export interface StatementEntry extends Omit<LedgerEntry, 'account_id' | 'environment'> {
  running_balance: Cents;
}

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito',
  outros: 'Outros',
};

export const TAX_STATUS_LABEL: Record<InvoiceTaxStatus, string> = {
  nao_aplica: 'Não se aplica',
  pendente: 'NF pendente',
  emitida: 'NF emitida',
};

export interface Card {
  id: string;
  environment: Environment;
  name: string;
  bank: string;
  color: string;
  closing_day: number;
  due_day: number;
  archived_at: string | null;
}

export interface CardPurchase {
  id: string;
  environment: Environment;
  card_id: string;
  category_id: string;
  description: string;
  purchase_date: IsoDate;
  amount: Cents;
  installments: number;
  deleted_at: string | null;
}

export interface InvoiceSummary {
  invoice_id: string;
  environment: Environment;
  card_id: string;
  reference_month: IsoDate;
  closing_date: IsoDate;
  due_date: IsoDate;
  total_amount: Cents;
  items: number;
  payment_id: string | null;
  paid_amount: Cents | null;
  payment_date: IsoDate | null;
  payment_account_id: string | null;
  status: InvoiceStatus;
}

export interface CardInstallment {
  purchase_id: string;
  invoice_id: string;
  number: number;
  installments: number;
  amount: Cents;
  description: string;
  category_id: string;
  purchase_date: IsoDate;
  purchase_amount: Cents;
}

/** Despesa por competência: de conta (pela data) ou compra no cartão (pela data da compra). */
export interface ExpenseEntry {
  environment: Environment;
  entry_date: IsoDate;
  source: 'despesa' | 'compra_cartao';
  source_id: string;
  amount: Cents;
  description: string;
  category_id: string;
  payment_method: PaymentMethod;
  account_id: string | null;
  card_id: string | null;
  installments: number;
}

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  aberta: 'Aberta',
  fechada: 'Fechada',
  vencida: 'Vencida',
  paga: 'Paga',
};

export interface RecurrenceRule {
  id: string;
  environment: Environment;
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

export interface MonthOverview {
  current_balance: Cents;
  income_received: Cents;
  income_pending: Cents;
  expenses_month: Cents;
  expenses_pending: Cents;
  invoices_pending: Cents;
  overdue_count: number;
  projected_balance: Cents;
  /** Saídas pendentes até o fim do mês (despesas previstas, inclusive atrasadas, e faturas). */
  pending_outflows: Cents;
  /** Recebimentos previstos pendentes até o fim do mês. */
  pending_inflows: Cents;
  /** Caixa atual menos as saídas pendentes (sem receitas futuras). */
  after_bills_balance: Cents;
}

export interface CategoryMonthStatus {
  category_id: string;
  name: string;
  color: string;
  archived: boolean;
  budget: Cents | null;
  spent: Cents;
  planned: Cents;
  level: BudgetLevel;
}

export const STATUS_LABEL: Record<TransactionStatus | 'atrasado', string> = {
  previsto: 'Previsto',
  atrasado: 'Atrasado',
  realizado: 'Realizado',
  cancelado: 'Cancelado',
};

export type ReserveKind = 'guardar' | 'retirar' | 'rendimento';

export const RESERVE_KIND_LABEL: Record<ReserveKind, string> = {
  guardar: 'Guardar',
  retirar: 'Retirar',
  rendimento: 'Rendimento',
};

export interface ReserveMovement {
  id: string;
  environment: Environment;
  account_id: string | null;
  goal_id: string | null;
  kind: ReserveKind;
  amount: Cents;
  movement_date: IsoDate;
  reason: string | null;
}

export interface GoalProgress {
  goal_id: string;
  environment: Environment;
  title: string;
  target_amount: Cents;
  account_id: string | null;
  archived_at: string | null;
  saved_amount: Cents;
  remaining_amount: Cents;
}

export interface Wish {
  id: string;
  environment: Environment;
  title: string;
  target_amount: Cents | null;
  notes: string | null;
  converted_goal_id: string | null;
}
