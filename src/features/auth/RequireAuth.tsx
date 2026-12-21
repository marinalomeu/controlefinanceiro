import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) {
    return (
      <p className="page-status" role="status">
        Carregando…
      </p>
    );
  }
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
