import { useState } from 'react';
import { useGoals } from '../../lib/queries';
import type { AccountWithBalance, ReserveKind } from '../../lib/types';
import { Money } from '../../ui/Money';
import { ReserveDialog } from './ReserveDialog';
import { ReserveHistory } from './ReserveHistory';

/** Seção de reservas no detalhe da conta: guardar, retirar, rendimento e histórico. */
export function AccountReserves({ account }: { account: AccountWithBalance }) {
  const goals = useGoals(account.environment);
  const [kind, setKind] = useState<ReserveKind | null>(null);
  const goalNames = new Map((goals.data ?? []).map((g) => [g.goal_id, g.title] as const));
  const linked = (goals.data ?? []).filter((g) => g.account_id === account.id);
  const inGoals = linked.reduce((s, g) => s + g.saved_amount, 0);
  const free = account.reserved_balance - inGoals;
  const archived = Boolean(account.archived_at);

  return (
    <section className="card" aria-labelledby="reservas-title">
      <div className="section-header">
        <h2 id="reservas-title">Reservas</h2>
        {!archived && (
          <div className="header-actions">
            <button type="button" className="button ghost" onClick={() => setKind('guardar')}>
              Guardar
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={() => setKind('retirar')}
              disabled={free <= 0}
            >
              Retirar
            </button>
            <button type="button" className="button ghost" onClick={() => setKind('rendimento')}>
              Rendimento
            </button>
          </div>
        )}
      </div>
      {linked.length > 0 && (
        <p className="muted small">
          Do reservado, {linked.length === 1 ? 'a meta' : 'as metas'}{' '}
          {linked.map((g) => g.title).join(', ')} {linked.length === 1 ? 'tem' : 'têm'}{' '}
          <Money value={inGoals} />. Movimente metas pela tela Metas.
        </p>
      )}
      <ReserveHistory filter={{ accountId: account.id }} goalNames={goalNames} />
      {kind && (
        <ReserveDialog
          title="Reserva"
          accountId={account.id}
          goalId={null}
          initialKind={kind}
          available={account.available_balance}
          reserved={free}
          onClose={() => setKind(null)}
        />
      )}
    </section>
  );
}
