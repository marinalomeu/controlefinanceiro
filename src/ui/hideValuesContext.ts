import { createContext, useContext } from 'react';

export interface HideValuesState {
  hidden: boolean;
  toggle: () => void;
}

export const HideValuesContext = createContext<HideValuesState>({
  hidden: false,
  toggle: () => {},
});

export const useHideValues = () => useContext(HideValuesContext);

/** Preferência de exibição no navegador (não é dado financeiro). */
export const HIDE_VALUES_KEY = 'cf.ocultarValores';
