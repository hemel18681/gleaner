'use client';

import './globals.css';

/** Last resort when the root layout itself fails: no app shell, just a way back. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · Gleaner</title>
        <main className="auth">
          <div className="card auth-card system-card" role="alert">
            <p className="system-code bad">Error</p>
            <h1>Gleaner couldn&apos;t open</h1>
            <p className="muted">Try again in a moment.</p>
            <div className="actions">
              <button className="btn btn-primary" onClick={reset}>
                Try again
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
