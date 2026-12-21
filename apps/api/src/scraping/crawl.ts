import { extractPage, ExtractedItem } from './extract';
import { fetchPage, FetchError, FetchOptions, HostThrottle, RobotsBlockedError } from './fetcher';
import type { Recipe } from './recipe';
import { rulesFromResponse, RobotsRules } from './robots';
import { BlockedUrlError } from './url-guard';

export type LogLevel = 'info' | 'warn' | 'error';

export interface CrawlOptions {
  /** Hard cap on pages for this run, across all start addresses. */
  maxPages: number;
  /** Least time between two requests to one host. robots.txt Crawl-delay can raise it. */
  minDelayMs: number;
  /** The product token matched against robots.txt groups, such as "Gleaner". */
  productToken: string;
}

export interface CrawlDeps {
  fetch: FetchOptions;
  throttle: HostThrottle;
  robots: RobotsCache;
  log: (level: LogLevel, message: string) => void;
  /** Asked before each page. True ends the run after the page it is on, keeping what was found. */
  shouldStop?: () => Promise<boolean>;
}

export interface CrawlResult {
  items: ExtractedItem[];
  pagesFetched: number;
  pagesFailed: number;
  pagesBlocked: number;
  /** True only when every page that should have been read was read. Removals are trusted only then. */
  complete: boolean;
  /** Someone pressed Stop. */
  stopped?: boolean;
  warnings: string[];
  errors: string[];
  bytes: number;
}

/** One robots.txt per origin, kept for an hour. */
export class RobotsCache {
  private readonly cache = new Map<string, { at: number; rules: Promise<RobotsRules> }>();

  constructor(private readonly ttlMs = 60 * 60 * 1000) {}

  get(origin: string, productToken: string, fetchOptions: FetchOptions, now: number): Promise<RobotsRules> {
    const hit = this.cache.get(origin);
    if (hit && now - hit.at < this.ttlMs) return hit.rules;
    const rules = fetchPage(`${origin}/robots.txt`, { ...fetchOptions, accept: 'text', maxAttempts: 2, maxBytes: 500_000 })
      .then((page) => rulesFromResponse(page.status, page.body, productToken))
      .catch((err) => rulesFromResponse(err instanceof FetchError ? err.status : null, '', productToken));
    this.cache.set(origin, { at: now, rules });
    return rules;
  }
}

/**
 * Walks the start addresses and their "next" links, reading items from each page.
 * Checks robots.txt before every page, waits between requests, and stops a chain
 * at the first page that fails rather than guessing.
 */
export async function crawl(recipe: Recipe, options: CrawlOptions, deps: CrawlDeps): Promise<CrawlResult> {
  const result: CrawlResult = { items: [], pagesFetched: 0, pagesFailed: 0, pagesBlocked: 0, complete: true, warnings: [], errors: [], bytes: 0 };
  const seenKeys = new Set<string>();
  const visited = new Set<string>();
  const maxPerChain = recipe.pagination?.maxPages ?? 1;
  const now = () => (deps.fetch.sleeper ?? { now: Date.now }).now();

  const announced = new Set<string>();
  const rulesFor = async (url: string) => {
    const origin = new URL(url).origin;
    const rules = await deps.robots.get(origin, options.productToken, deps.fetch, now());
    if (!announced.has(origin)) {
      announced.add(origin);
      const what = { parsed: 'read', none: 'not found, so every page is open', unreachable: 'unreachable, so the site is treated as closed' }[rules.source];
      deps.log('info', `robots.txt on ${new URL(url).host}: ${what}${rules.crawlDelay ? `, Crawl-delay ${rules.crawlDelay} s` : ''}`);
    }
    return rules;
  };

  for (const start of recipe.startUrls) {
    let url: string | null = start;
    let inChain = 0;
    while (url && inChain < maxPerChain) {
      if (result.pagesFetched + result.pagesFailed >= options.maxPages) {
        result.warnings.push(`Stopped at the limit of ${options.maxPages} pages for one run.`);
        deps.log('warn', `Page limit of ${options.maxPages} reached`);
        return result;
      }
      if (visited.has(url)) break;
      if (deps.shouldStop && (await deps.shouldStop())) {
        result.stopped = true;
        result.complete = false;
        deps.log('warn', `Stopped by hand before ${url}`);
        return result;
      }
      visited.add(url);
      inChain += 1;

      const rules = await rulesFor(url);
      if (!rules.isAllowed(url)) {
        result.pagesBlocked += 1;
        result.complete = false;
        const why = rules.source === 'unreachable' ? 'robots.txt could not be read, so the site is treated as closed' : 'robots.txt does not allow it';
        result.errors.push(`Skipped ${url}: ${why}.`);
        deps.log('warn', `Skipped ${url}: ${why}`);
        break;
      }

      const host = new URL(url).host;
      const delay = Math.max(options.minDelayMs, (rules.crawlDelay ?? 0) * 1000);
      const waited = await deps.throttle.wait(host, delay);
      if (waited > 0) deps.log('info', `Waited ${(waited / 1000).toFixed(1)} s before ${host}`);

      try {
        const page = await fetchPage(url, { ...deps.fetch, isAllowed: async (u) => (await rulesFor(u)).isAllowed(u) });
        result.pagesFetched += 1;
        result.bytes += page.bytes;
        const extraction = extractPage(page.body, page.finalUrl, recipe);
        let added = 0;
        for (const item of extraction.items) {
          if (seenKeys.has(item.key)) continue;
          seenKeys.add(item.key);
          result.items.push(item);
          added += 1;
        }
        result.warnings.push(...extraction.warnings);
        for (const w of extraction.warnings) deps.log('warn', w);
        deps.log('info', `${page.status} ${url} · ${added} items · ${(page.bytes / 1024).toFixed(0)} KB${page.attempts > 1 ? ` · ${page.attempts} tries` : ''}`);
        url = extraction.nextUrl;
      } catch (err) {
        result.pagesFailed += 1;
        result.complete = false;
        const message = err instanceof Error ? err.message : String(err);
        if (err instanceof RobotsBlockedError || err instanceof BlockedUrlError) result.pagesBlocked += 1;
        result.errors.push(`${url}: ${message}`);
        deps.log('error', `${url}: ${message}`);
        url = null;
      }
    }
    if (url && recipe.pagination && inChain >= maxPerChain) {
      result.warnings.push(`Stopped after ${maxPerChain} pages from ${start} (the recipe's page limit).`);
    }
  }
  return result;
}
