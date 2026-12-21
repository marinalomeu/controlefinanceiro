import type { IsoDate } from './dates';

export type DisplayStatus = 'previsto' | 'atrasado' | 'realizado' | 'cancelado';

/** "Atrasado" é derivado: previsto com data anterior a hoje. */
export function displayStatus(
  t: { status: 'previsto' | 'realizado' | 'cancelado'; planned_date: IsoDate | null },
  today: IsoDate,
): DisplayStatus {
  if (t.status === 'previsto' && t.planned_date !== null && t.planned_date < today)
    return 'atrasado';
  return t.status;
}

/** Percentual de consumo do limite, arredondado para baixo; null sem limite. */
export function budgetPercent(spent: number, budget: number | null): number | null {
  if (budget === null || budget <= 0) return null;
  return Math.floor((spent * 100) / budget);
}
