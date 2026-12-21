import { useState, type FormEvent } from 'react';
import * as api from '../../lib/api';
import { toUserMessage } from '../../lib/errors';
import { useCategories, useFinanceMutation } from '../../lib/queries';
import type { Category, Environment } from '../../lib/types';
import { Modal } from '../../ui/Modal';
import { EmptyState, ErrorState, Loading } from '../../ui/states';
import { Field } from '../../ui/Field';

type Editing = { category: Category | null; parent: Category | null };

export function CategoriesSettings({ environment }: { environment: Environment }) {
  const categories = useCategories();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archive = useFinanceMutation((c: Category) =>
    api.updateCategory(c.id, { archived_at: c.archived_at ? null : new Date().toISOString() }),
  );

  if (categories.isPending) return <Loading />;
  if (categories.isError)
    return <ErrorState error={categories.error} onRetry={categories.refetch} />;
  const all = categories.data.filter((c) => c.environment === environment);
  const visible = all.filter((c) => showArchived || !c.archived_at);
  const parents = visible.filter((c) => !c.parent_id);

  const item = (c: Category, parent: Category | null) => (
    <div className="settings-item" style={{ borderLeftColor: c.color }}>
      <span className="entry-main">
        <span>
          {c.name} {c.archived_at && <span className="badge">Arquivada</span>}
        </span>
      </span>
      <span className="row-actions">
        {!parent && !c.archived_at && (
          <button
            type="button"
            className="link-button"
            onClick={() => setEditing({ category: null, parent: c })}
          >
            + Subcategoria
          </button>
        )}
        <button
          type="button"
          className="link-button"
          onClick={() => setEditing({ category: c, parent })}
        >
          Editar
        </button>
        <button
          type="button"
          className="link-button"
          disabled={archive.isPending || Boolean(parent?.archived_at && c.archived_at)}
          onClick={() => archive.mutate(c)}
        >
          {c.archived_at ? 'Reativar' : 'Arquivar'}
        </button>
      </span>
    </div>
  );

  return (
    <section aria-labelledby="cat-title">
      <div className="section-header">
        <h2 id="cat-title">Categorias {environment}</h2>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          Mostrar arquivadas
        </label>
        <button
          type="button"
          className="button primary"
          onClick={() => setEditing({ category: null, parent: null })}
        >
          Nova categoria
        </button>
      </div>
      {parents.length === 0 ? (
        <EmptyState title="Nenhuma categoria neste ambiente" />
      ) : (
        <ul className="settings-list">
          {parents.map((p) => (
            <li key={p.id} className="card category-block">
              {item(p, null)}
              <ul className="sub-list">
                {visible
                  .filter((c) => c.parent_id === p.id)
                  .map((c) => (
                    <li key={c.id}>{item(c, p)}</li>
                  ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {archive.isError && (
        <p role="alert" className="error-text">
          {toUserMessage(archive.error)}
        </p>
      )}
      <p className="muted small">
        Arquivar mantém a categoria nos lançamentos e relatórios antigos, mas a remove das opções de
        novos lançamentos.
      </p>
      {editing && (
        <CategoryDialog environment={environment} {...editing} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

function CategoryDialog({
  environment,
  category,
  parent,
  onClose,
}: Editing & { environment: Environment; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState(category?.color ?? parent?.color ?? '#8a7fd6');
  const [error, setError] = useState<string | null>(null);
  const save = useFinanceMutation(async () => {
    if (category) await api.updateCategory(category.id, { name: name.trim(), color });
    else
      await api.createCategory({
        environment,
        parent_id: parent?.id ?? null,
        name: name.trim(),
        color,
      });
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError('Informe o nome.');
    try {
      await save.mutateAsync(undefined);
      onClose();
    } catch (e) {
      setError(toUserMessage(e));
    }
  }

  const title = category
    ? 'Editar categoria'
    : parent
      ? `Nova subcategoria de ${parent.name}`
      : 'Nova categoria';

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Nome">
          {(id) => (
            <input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Field label="Cor">
          {(id) => (
            <input id={id} type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          )}
        </Field>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="button primary" disabled={save.isPending}>
            Salvar
          </button>
        </div>
      </form>
    </Modal>
  );
}
