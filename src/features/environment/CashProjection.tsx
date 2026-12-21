import { formatDateBR, todayInSaoPaulo } from '../../domain/dates';
import type { MonthOverview } from '../../lib/types';
import { Money } from '../../ui/Money';
import { ErrorState, Loading } from '../../ui/states';
import { ICONS, LineIcon } from '../../ui/BrandMark';

interface Props {
  overview: MonthOverview | null | undefined;
  monthEnd: string;
  error?: unknown;
  onRetry?: () => void;
}

/**
 * Projeção de caixa do mês selecionado (definição aprovada): caixa atual, após as contas
 * previstas (sem receitas futuras) e projetado com os recebimentos. Somente simulação:
 * nada aqui altera saldos ou confirma lançamentos.
 */
export function CashProjection({ overview, monthEnd, error, onRetry }: Props) {
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!overview) return <Loading />;
  const past = monthEnd < todayInSaoPaulo();

  if (past) {
    return (
      <section aria-label="Caixa" className="cash-projection">
        <dl className="balance-cards cash-cards">
          <div className="card cash-now">
            <span className="cash-icon">
              <LineIcon d={ICONS.wallet} />
            </span>
            <dt>Disponível no fim do mês</dt>
            <dd>
              <Money value={overview.projected_balance} />
            </dd>
          </div>
        </dl>
        <p className="muted small">Mês encerrado: valor realizado, sem simulação.</p>
      </section>
    );
  }

  return (
    <section aria-label="Projeção de caixa" className="cash-projection">
      <dl className="balance-cards cash-cards">
        <div className="card cash-now">
          <span className="cash-icon">
            <LineIcon d={ICONS.wallet} />
          </span>
          <dt>Caixa atual</dt>
          <dd>
            <Money value={overview.current_balance} />
          </dd>
          <span className="muted small">disponível hoje, sem reservas</span>
        </div>
        <div className="card cash-after">
          <span className="cash-icon">
            <LineIcon d={ICONS.receipt} />
          </span>
          <dt>Após contas previstas</dt>
          <dd>
            <Money value={overview.after_bills_balance} />
          </dd>
          <span className="muted small">
            − <Money value={overview.pending_outflows} /> a pagar
          </span>
        </div>
        <div className="card highlight-card cash-projected">
          <span className="cash-icon">
            <LineIcon d={ICONS.trend} />
          </span>
          <dt>Caixa projetado</dt>
          <dd>
            <Money value={overview.projected_balance} />
          </dd>
          <span className="muted small">
            + <Money value={overview.pending_inflows} /> a receber
          </span>
        </div>
      </dl>
      <p className="muted small">
        Simulação até {formatDateBR(monthEnd)}, com contas e faturas pendentes (inclusive
        atrasadas). Não altera saldos.
      </p>
    </section>
  );
}
