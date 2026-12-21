// Períodos de consulta (dia, semana, mês) sobre datas civis ISO.
import type { IsoDate } from './dates';

export type PeriodKind = 'dia' | 'semana' | 'mes';

export interface Period {
  kind: PeriodKind;
  from: IsoDate;
  to: IsoDate;
}

function toUtc(date: IsoDate): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function toIso(date: Date): IsoDate {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = toUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toIso(d);
}

export function addMonths(date: IsoDate, months: number): IsoDate {
  const d = toUtc(date);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return toIso(target);
}

export function monthRange(date: IsoDate): { from: IsoDate; to: IsoDate } {
  const from = `${date.slice(0, 7)}-01`;
  return { from, to: addDays(addMonths(from, 1), -1) };
}

/** Semana de segunda a domingo. */
export function periodFor(kind: PeriodKind, anchor: IsoDate): Period {
  if (kind === 'dia') return { kind, from: anchor, to: anchor };
  if (kind === 'semana') {
    const weekday = (toUtc(anchor).getUTCDay() + 6) % 7; // 0 = segunda
    const from = addDays(anchor, -weekday);
    return { kind, from, to: addDays(from, 6) };
  }
  return { kind, ...monthRange(anchor) };
}

export function shiftPeriod(period: Period, steps: number): Period {
  if (period.kind === 'dia') return periodFor('dia', addDays(period.from, steps));
  if (period.kind === 'semana') return periodFor('semana', addDays(period.from, 7 * steps));
  return periodFor('mes', addMonths(period.from, steps));
}

const monthFormatter = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatPeriod(period: Period): string {
  if (period.kind === 'mes') {
    const text = monthFormatter.format(toUtc(period.from));
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  if (period.kind === 'dia') return dayFormatter.format(toUtc(period.from));
  return `${dayFormatter.format(toUtc(period.from))} – ${dayFormatter.format(toUtc(period.to))}`;
}
