import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { HIDE_VALUES_KEY, HideValuesContext } from './hideValuesContext';

function readPreference(): boolean {
  try {
    return localStorage.getItem(HIDE_VALUES_KEY) === '1';
  } catch {
    return false;
  }
}

export function HideValuesProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(readPreference);
  const toggle = useCallback(() => {
    setHidden((h) => {
      try {
        localStorage.setItem(HIDE_VALUES_KEY, h ? '0' : '1');
      } catch {
        // Sem armazenamento: vale só nesta sessão.
      }
      return !h;
    });
  }, []);
  const value = useMemo(() => ({ hidden, toggle }), [hidden, toggle]);
  return (
    <HideValuesContext.Provider value={value}>
      <div className={hidden ? 'values-hidden' : undefined}>{children}</div>
    </HideValuesContext.Provider>
  );
}
