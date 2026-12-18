/**
 * robots.txt, following RFC 9309:
 * - the group for our product token wins over "*"; several groups for one agent are merged;
 * - the longest matching rule wins, and on a tie Allow wins;
 * - "*" matches any run of characters and "$" anchors the end;
 * - a 4xx robots.txt means no rules; a 5xx or no answer means "assume everything is disallowed".
 * Crawl-delay is not in the RFC, but we honour it (capped) because site owners use it.
 */

interface Rule {
  allow: boolean;
  pattern: string;
  regex: RegExp;
}

interface Group {
  agents: string[];
  rules: Rule[];
  crawlDelay?: number;
}

export interface RobotsRules {
  /** True when the URL's path and query may be fetched. */
  isAllowed(url: string): boolean;
  /** Seconds, if the site asked for one. */
  crawlDelay: number | null;
  /** 'parsed' for a real file, 'none' when it doesn't exist (4xx), 'unreachable' when it couldn't be read (5xx, network). */
  source: 'parsed' | 'none' | 'unreachable';
}

export const MAX_CRAWL_DELAY_SECONDS = 60;

function toRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Percent-encodes characters that browsers encode, so rules and URLs compare the same way. */
function normalizePath(path: string): string {
  return path.replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());
}

export function parseRobots(body: string, productToken: string): RobotsRules {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === 'allow' || key === 'disallow') {
      // An empty Disallow means "nothing is disallowed"; it adds no rule.
      if (!value) continue;
      const pattern = normalizePath(value.startsWith('/') || value.startsWith('*') ? value : `/${value}`);
      current.rules.push({ allow: key === 'allow', pattern, regex: toRegex(pattern) });
    } else if (key === 'crawl-delay') {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds >= 0) current.crawlDelay = seconds;
    }
  }

  const token = productToken.toLowerCase();
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules);
  const delays = chosen.map((g) => g.crawlDelay).filter((d): d is number => d !== undefined);

  return {
    source: 'parsed',
    crawlDelay: delays.length ? Math.min(Math.max(...delays), MAX_CRAWL_DELAY_SECONDS) : null,
    isAllowed(url: string) {
      let target: string;
      try {
        const u = new URL(url);
        target = normalizePath(u.pathname + u.search);
      } catch {
        return false;
      }
      if (target === '/robots.txt') return true;
      let best: Rule | null = null;
      for (const rule of rules) {
        if (!rule.regex.test(target)) continue;
        const longer = !best || rule.pattern.length > best.pattern.length;
        const tieAllow = best && rule.pattern.length === best.pattern.length && rule.allow && !best.allow;
        if (longer || tieAllow) best = rule;
      }
      return best ? best.allow : true;
    },
  };
}

export const allowAll = (): RobotsRules => ({ source: 'none', crawlDelay: null, isAllowed: () => true });
export const disallowAll = (): RobotsRules => ({ source: 'unreachable', crawlDelay: null, isAllowed: () => false });

/** Picks the rules from the robots.txt response status, per RFC 9309 section 2.3.1. */
export function rulesFromResponse(status: number | null, body: string, productToken: string): RobotsRules {
  if (status !== null && status >= 200 && status < 300) return parseRobots(body, productToken);
  if (status !== null && status >= 400 && status < 500 && status !== 429) return allowAll();
  return disallowAll();
}
