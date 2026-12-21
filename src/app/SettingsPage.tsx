import { useState } from 'react';
import type { Environment } from '../lib/types';
import { AccountsSettings } from '../features/accounts/AccountsSettings';
import { CategoriesSettings } from '../features/categories/CategoriesSettings';
import { CardsSettings } from '../features/cards/CardsSettings';

export function SettingsPage() {
  const [environment, setEnvironment] = useState<Environment>('PF');
  return (
    <div className="page">
      <div className="page-header">
        <h1>Configurações</h1>
        <div className="segmented" role="radiogroup" aria-label="Ambiente">
          {(['PF', 'PJ'] as Environment[]).map((env) => (
            <button
              key={env}
              type="button"
              role="radio"
              aria-checked={environment === env}
              className={environment === env ? 'active' : ''}
              onClick={() => setEnvironment(env)}
            >
              {env}
            </button>
          ))}
        </div>
      </div>
      <div className="card">
        <AccountsSettings environment={environment} />
      </div>
      <div className="card">
        <CardsSettings environment={environment} />
      </div>
      <div className="card">
        <CategoriesSettings environment={environment} />
      </div>
    </div>
  );
}
