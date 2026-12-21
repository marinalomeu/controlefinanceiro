/** Progresso da meta em % (arredondado para baixo; pode passar de 100). */
export function goalPercent(saved: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.floor((saved * 100) / target));
}
