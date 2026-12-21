// Datas civis no formato ISO (YYYY-MM-DD), sempre no fuso America/Sao_Paulo.

export const TIME_ZONE = 'America/Sao_Paulo';

export type IsoDate = string;

const isoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayInSaoPaulo(now: Date = new Date()): IsoDate {
  return isoFormatter.format(now);
}

export function formatDateBR(date: IsoDate): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError(`Data inválida: ${date}`);
  return `${match[3]}/${match[2]}/${match[1]}`;
}
