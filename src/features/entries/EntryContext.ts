import { createContext, useContext } from 'react';
import type { Environment } from '../../lib/types';

export type EntryMode = 'despesa' | 'receita' | 'transferencia';

export interface EntryRequest {
  mode?: EntryMode;
  environment?: Environment;
  accountId?: string;
  /** Edição de um lançamento existente. */
  edit?: { kind: 'transaction' | 'transfer'; id: string };
}

export const EntryContext = createContext<(request: EntryRequest) => void>(() => {});

export const useOpenEntry = () => useContext(EntryContext);
