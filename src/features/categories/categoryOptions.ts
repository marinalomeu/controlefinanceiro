import type { Category, Environment } from '../../lib/types';

export interface CategoryOption {
  id: string;
  label: string;
}

/** Categorias ativas de um ambiente, ordenadas como "Mãe" seguida de "Mãe › Sub". */
export function categoryOptions(
  categories: Category[],
  environment: Environment,
): CategoryOption[] {
  const active = categories.filter((c) => c.environment === environment && !c.archived_at);
  const parents = active.filter((c) => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  return parents.flatMap((p) => [
    { id: p.id, label: p.name },
    ...active
      .filter((c) => c.parent_id === p.id)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ id: c.id, label: `${p.name} › ${c.name}` })),
  ]);
}

/** Nome completo de qualquer categoria (inclusive arquivada), para histórico. */
export function categoryLabel(categories: Category[], id: string | null): string {
  if (!id) return '';
  const cat = categories.find((c) => c.id === id);
  if (!cat) return '';
  const parent = cat.parent_id ? categories.find((c) => c.id === cat.parent_id) : undefined;
  return parent ? `${parent.name} › ${cat.name}` : cat.name;
}
