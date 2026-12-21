import type { ReactNode } from 'react';
import { toUserMessage } from '../lib/errors';

export function Loading({ label = 'Carregando…' }: { label?: string }) {
  return (
    <p className="page-status" role="status">
      {label}
    </p>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="card state-card" role="alert">
      <p className="error-text">{toUserMessage(error)}</p>
      {onRetry && (
        <button type="button" className="button ghost" onClick={onRetry}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card state-card">
      <p className="state-title">{title}</p>
      {children}
    </div>
  );
}
