import type { FetchFn, Sleeper } from './fetcher';
import type { Lookup } from './url-guard';

/** The outside world the scraper touches. Tests replace it with a fake web and an instant clock. */
export interface ScrapeEnv {
  fetch?: FetchFn;
  lookup?: Lookup;
  sleeper?: Sleeper;
}

export const SCRAPE_ENV = Symbol('SCRAPE_ENV');
