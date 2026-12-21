import { useCallback, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { EntryContext, type EntryRequest } from '../features/entries/EntryContext';
import { EntryForm } from '../features/entries/EntryForm';
import { Modal } from '../ui/Modal';

const views = [
  { to: '/pf', label: 'PF' },
  { to: '/pj', label: 'PJ' },
  { to: '/consolidado', label: 'Consolidado' },
];

export function AppLayout() {
  const { signOut } = useAuth();
  const location = useLocation();
  const [entry, setEntry] = useState<EntryRequest | null>(null);
  const openEntry = useCallback((request: EntryRequest) => setEntry(request), []);
  const closeEntry = useCallback(() => setEntry(null), []);
  const currentEnv = location.pathname.startsWith('/pj') ? 'PJ' : 'PF';

  return (
    <EntryContext.Provider value={openEntry}>
      <div className="app-shell">
        <header className="app-header">
          <span className="brand">Controle Financeiro</span>
          <nav aria-label="Ambiente" className="env-nav">
            {views.map((v) => (
              <NavLink key={v.to} to={v.to} className="env-link">
                {v.label}
              </NavLink>
            ))}
          </nav>
          <NavLink to="/planejamento" className="header-link">
            Planejamento
          </NavLink>
          <NavLink to="/metas" className="header-link">
            Metas
          </NavLink>
          <NavLink to="/configuracoes" className="header-link">
            Configurações
          </NavLink>
          <button type="button" className="button ghost" onClick={() => void signOut()}>
            Sair
          </button>
        </header>
        <main className="app-main">
          <Outlet />
        </main>
        <button
          type="button"
          className="fab"
          aria-label="Lançamento rápido"
          onClick={() => openEntry({ environment: currentEnv })}
        >
          +
        </button>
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
