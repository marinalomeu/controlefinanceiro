export function PlaceholderPage({ title }: { title: string }) {
  return (
    <section className="card empty-state">
      <h1>{title}</h1>
      <p className="muted">Em construção.</p>
    </section>
  );
}
