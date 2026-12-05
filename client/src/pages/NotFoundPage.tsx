import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <main className="entry-shell">
      <section className="entry-card" aria-labelledby="not-found-heading">
        <h1 id="not-found-heading">Page Not Found</h1>
        <p className="entry-subtitle">
          Use <code>/</code> to enter a room or open <code>/&lt;room&gt;/&lt;playerName&gt;</code>.
        </p>
        <Link to="/" className="primary-link">
          Go to Entry Page
        </Link>
      </section>
    </main>
  );
}
