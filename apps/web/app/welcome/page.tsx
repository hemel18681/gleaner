import type { Metadata } from "next";
import Link from "next/link";
import { ChangesChart } from "@/components/charts";
import { Brand } from "@/components/ui";

export const metadata: Metadata = {
  title: "Know the moment a price or stock level changes",
};

/** One small line drawing per feature, on an 18 by 18 grid. */
const ICONS: Record<string, string> = {
  "Recipes, not code": "M4 3h7l3 3v9H4zM11 3v3h3M7 9h4M7 12h3",
  "Every change, on a chart": "M3 13l4-4 3 3 5-6M3 15h12",
  "Alerts that never flood":
    "M5 12V8a4 4 0 0 1 8 0v4l1.5 2h-11zM7.5 15.5a1.6 1.6 0 0 0 3 0",
  "Polite by design":
    "M9 3l5 2v4c0 3-2 5.5-5 6.5C6 14.5 4 12 4 9V5zM6.8 9.2l1.6 1.6 3-3.2",
  "Runs free": "M9 3v2M9 13v2M3 9h2M13 9h2M9 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  "Exports for clients": "M9 3v8M5.5 7.5L9 11l3.5-3.5M4 13v2h10v-2",
};

const FEATURES = [
  [
    "Recipes, not code",
    "Point at one product, pick the fields, press Test. Pages, prices and stock are read the same way every run.",
  ],
  [
    "Every change, on a chart",
    "Price up or down, sold out or back, new or gone. Step charts show exactly when a price held.",
  ],
  [
    "Alerts that never flood",
    "Email, Slack or Discord, at most one message per alert per run, with the run linked.",
  ],
  [
    "Polite by design",
    "robots.txt first, a second or more between pages, and a public page for site owners.",
  ],
  [
    "Runs free",
    "GitHub Actions does the scheduled scraping and a free Postgres keeps the history.",
  ],
  [
    "Exports for clients",
    "CSV that opens cleanly in Excel, JSON, and the full price history.",
  ],
];

/** A fixed sample for the picture in the hero, so the page needs no data to look alive. */
const NOW = new Date("2026-12-21T12:00:00Z");
const SAMPLE = Array.from({ length: 14 }, (_, i) => {
  const day = new Date(NOW.getTime() - (13 - i) * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return [
    { day, kind: "price_down", n: (i * 7) % 5 },
    { day, kind: "price_up", n: (i * 3) % 4 },
    { day, kind: "back_in_stock", n: i % 3 === 0 ? 2 : 0 },
    { day, kind: "out_of_stock", n: (i * 5) % 3 },
  ];
}).flat();

export default function WelcomePage() {
  return (
    <div style={{ background: "var(--bg)", minHeight: "100vh" }}>
      <div className="landing">
        <nav className="landing-nav" aria-label="Gleaner">
          <Brand href="/welcome" />
          <div className="actions">
            <Link href="/bot" className="btn btn-ghost">
              For site owners
            </Link>
            <Link href="/sign-in" className="btn">
              Sign in
            </Link>
          </div>
        </nav>
        <main>
          <section className="hero">
            <div>
              <span className="pill good">Open source · runs free</span>
              <h1 style={{ marginTop: 14 }}>
                Know the moment a price or stock level changes.
              </h1>
              <p>
                Gleaner reads the shops you choose on a schedule, keeps every
                price it has seen, and tells you what changed in plain words.
              </p>
              <div className="actions">
                <Link href="/" className="btn btn-primary">
                  Open the dashboard
                </Link>
                <Link href="/sign-in" className="btn">
                  Sign in
                </Link>
              </div>
              <p className="muted small" style={{ marginTop: 14 }}>
                Where the public demo is on, the dashboard opens read-only with
                a practice shop whose prices change every day.
              </p>
            </div>
            <div className="hero-shot" aria-hidden="true">
              <div
                className="kpis"
                style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}
              >
                <div className="kpi">
                  <div className="kpi-label">Items tracked</div>
                  <div className="kpi-value">24</div>
                </div>
                <div className="kpi">
                  <div className="kpi-label">Changes, last 24 h</div>
                  <div className="kpi-value">13</div>
                  <div className="kpi-note down">3 price drops</div>
                </div>
              </div>
              <ChangesChart rows={SAMPLE} now={NOW} />
            </div>
          </section>
          <section className="features" aria-label="What Gleaner does">
            {FEATURES.map(([title, text]) => (
              <div className="card feature" key={title}>
                <span className="feature-icon">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 18 18"
                    aria-hidden="true"
                  >
                    <path
                      d={ICONS[title]}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </section>
          <section className="card cta-card">
            <div>
              <h2>Need prices from a site you sell against?</h2>
              <p className="muted" style={{ margin: "6px 0 0" }}>
                Scrapers and dashboards like this one can be built and hosted
                for you.
              </p>
            </div>
            <Link href="/sign-in" className="btn btn-primary">
              Get started
            </Link>
          </section>
        </main>
        <footer className="landing-foot">
          <span>Gleaner · MIT licence · made by Asif Hemel</span>
          <span>
            <Link href="/bot">About the bot</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}
