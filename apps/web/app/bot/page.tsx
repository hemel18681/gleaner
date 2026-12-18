import type { Metadata } from 'next';
import { Brand } from '@/components/ui';

export const metadata: Metadata = { title: 'About the Gleaner bot' };

/**
 * The page the bot's User-Agent points to, so a site owner who sees it in their logs
 * can find out who is reading and how to stop it.
 */
export default function BotPage() {
  return (
    <main className="auth" style={{ alignItems: 'start' }}>
      <article className="card" style={{ maxWidth: 680, width: '100%', lineHeight: 1.6 }}>
        <Brand />
        <h1>About the Gleaner bot</h1>
        <p>
          Gleaner is a small, self-hosted tool that reads public list pages, such as product listings, on a schedule and records what changed. If you saw <code className="mono">Gleaner/0.1</code> in your logs, someone is running a copy of it against your site.
        </p>
        <h2>How it behaves</h2>
        <ul>
          <li>It reads your robots.txt before any other page and skips every page it disallows for the Gleaner user agent or for all agents.</li>
          <li>It honours Crawl-delay and never waits less than one second between pages on the same site.</li>
          <li>It fetches a few pages per run, usually a handful of times a day, not continuously.</li>
          <li>It waits longer and retries when you answer 429 or 5xx, follows Retry-After, and gives up on a page after three tries.</li>
          <li>It does not sign in, fill in forms or solve challenges.</li>
        </ul>
        <h2>How to stop it</h2>
        <p>Add this to your robots.txt. It takes effect within an hour.</p>
        <pre className="log" style={{ display: 'block' }}>{`User-agent: Gleaner
Disallow: /`}</pre>
        <p className="muted small">The person running this copy is responsible for following your terms. The address after the plus sign in the user agent is theirs to set.</p>
      </article>
    </main>
  );
}
