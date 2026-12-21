import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';

const views = [
  { to: '/pf', label: 'PF' },
  { to: '/pj', label: 'PJ' },
  { to: '/consolidado', label: 'Consolidado' },
];

export function AppLayout() {
  const { signOut } = useAuth();
  return (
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
        <button type="button" className="button ghost" onClick={() => void signOut()}>
          Sair
        </button>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
