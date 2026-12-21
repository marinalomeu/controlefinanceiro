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
