import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';
import type { IsoDate } from '../domain/dates';
import type { Environment } from './types';

export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: api.listAccounts });

export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: api.listCategories });

export const useLedger = (environment: Environment, from: IsoDate, to: IsoDate) =>
  useQuery({
    queryKey: ['ledger', environment, from, to],
    queryFn: () => api.listLedger({ environment, from, to }),
  });

export const useStatement = (accountId: string, from: IsoDate, to: IsoDate) =>
  useQuery({
    queryKey: ['statement', accountId, from, to],
    queryFn: () => api.getStatement(accountId, from, to),
  });

/** Mutação financeira: após sucesso, todos os dados derivados (saldos, extratos) são recarregados. */
export function useFinanceMutation<TArgs>(fn: (args: TArgs) => Promise<void>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries(),
  });
}

export const useCards = () => useQuery({ queryKey: ['cards'], queryFn: api.listCards });

export const useInvoices = (params: {
  environment?: Environment;
  cardId?: string;
  fromMonth?: IsoDate;
}) => useQuery({ queryKey: ['invoices', params], queryFn: () => api.listInvoices(params) });

export const useInstallments = (invoiceId: string, enabled = true) =>
  useQuery({
    queryKey: ['installments', invoiceId],
    queryFn: () => api.listInstallments(invoiceId),
    enabled,
  });

export const useExpenses = (environment: Environment, from: IsoDate, to: IsoDate) =>
  useQuery({
    queryKey: ['expenses', environment, from, to],
    queryFn: () => api.listExpenses({ environment, from, to }),
  });
