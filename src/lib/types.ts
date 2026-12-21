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
  | 'ajuste';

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
