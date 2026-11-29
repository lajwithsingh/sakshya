interface NotFoundScreenProps {
  readonly copy: Record<string, string>;
}

export function NotFoundScreen({ copy }: NotFoundScreenProps) {
  return (
    <main className="empty-state">
      <h1>{copy['notFoundTitle']}</h1>
      <p>{copy['notFoundBody']}</p>
      <a className="primary-action" href="/">{copy['backHome']}</a>
    </main>
  );
}
