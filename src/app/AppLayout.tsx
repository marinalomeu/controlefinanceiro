import { useCallback, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { EntryContext, type EntryRequest } from '../features/entries/EntryContext';
import { EntryForm } from '../features/entries/EntryForm';
import { useHideValues } from '../ui/hideValuesContext';
import { Modal } from '../ui/Modal';
import { BrandMark } from '../ui/BrandMark';

const sections = [
  { to: '/pf', label: 'PF', icon: 'M4 20c0-4 4-6 8-6s8 2 8 6M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8' },
  { to: '/pj', label: 'PJ', icon: 'M3 21h18M5 21V7l7-4 7 4v14M9 10h1M14 10h1M9 14h1M14 14h1' },
  { to: '/consolidado', label: 'Consolidado', icon: 'M4 19V9M10 19V5M16 19v-7M22 19H2' },
  { to: '/planejamento', label: 'Planejamento', icon: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4' },
  {
    to: '/metas',
    label: 'Metas',
    icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
  },
];

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="nav-icon">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppLayout() {
  const { signOut } = useAuth();
  const { hidden, toggle } = useHideValues();
  const location = useLocation();
  const [entry, setEntry] = useState<EntryRequest | null>(null);
  const openEntry = useCallback((request: EntryRequest) => setEntry(request), []);
  const closeEntry = useCallback(() => setEntry(null), []);
  const currentEnv = location.pathname.startsWith('/pj') ? 'PJ' : 'PF';
  // O consolidado é somente leitura: sem lançamento rápido.
  const readOnly = location.pathname.startsWith('/consolidado');

  return (
    <EntryContext.Provider value={openEntry}>
      <div className="app-shell">
        <header className="app-header">
          <span className="brand">
            <BrandMark />
            <span className="brand-name">Controle Financeiro</span>
          </span>
          <nav aria-label="Principal" className="main-nav">
            {sections.map((v) => (
              <NavLink key={v.to} to={v.to} className="nav-link">
                <Icon d={v.icon} />
                <span>{v.label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="header-tools">
            <button
              type="button"
              className="icon-button"
              aria-pressed={hidden}
              aria-label={hidden ? 'Mostrar valores' : 'Ocultar valores'}
              title={hidden ? 'Mostrar valores' : 'Ocultar valores'}
              onClick={toggle}
            >
              <Icon
                d={
                  hidden
                    ? 'M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3.1 3.6M6.6 6.6C4.3 8.2 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2'
                    : 'M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6'
                }
              />
            </button>
            <NavLink to="/configuracoes" className="header-link tool-link">
              <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              <span className="tool-label">Configurações</span>
            </NavLink>
            <button type="button" className="button ghost" onClick={() => void signOut()}>
              Sair
            </button>
          </div>
        </header>
        <main className="app-main">
          <Outlet />
        </main>
        {!readOnly && (
          <button
            type="button"
            className="fab"
            aria-label="Lançamento rápido"
            onClick={() => openEntry({ environment: currentEnv })}
          >
            +
          </button>
        )}
        {entry && (
          <Modal
            title={entry.edit ? 'Editar lançamento' : 'Lançamento rápido'}
            onClose={closeEntry}
          >
            <EntryForm request={entry} onDone={closeEntry} />
          </Modal>
        )}
      </div>
    </EntryContext.Provider>
  );
}
