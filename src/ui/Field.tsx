import { useId, type ReactNode } from 'react';

/**
 * Campo com rótulo associado por id (e não por aninhamento), para que leitores de tela
 * anunciem só o rótulo — e não todas as opções de um select.
 */
export function Field({
  label,
  children,
}: {
  label: ReactNode;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}
