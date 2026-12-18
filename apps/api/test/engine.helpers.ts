import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FetchFn, Sleeper } from '../src/scraping/fetcher';

export const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A clock whose sleep returns at once and moves time forward, so backoff and delays cost nothing in tests. */
export class FakeSleeper implements Sleeper {
  slept: number[] = [];
  constructor(public t = Date.parse('2026-12-01T00:00:00Z')) {}
  now() {
    return this.t;
  }
  async sleep(ms: number) {
    this.slept.push(ms);
    this.t += ms;
  }
}

export type Route = string | { status?: number; body?: string; headers?: Record<string, string> } | (() => Response);

/** A fake web: a map from URL to an answer. Unknown URLs get 404. Records every request. */
export function fakeWeb(routes: Record<string, Route | Route[]>) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const counters = new Map<string, number>();
  const fetch: FetchFn = async (url, init) => {
    calls.push({ url, headers: Object.fromEntries(Object.entries((init.headers as Record<string, string>) ?? {})) });
    let route = routes[url];
    if (Array.isArray(route)) {
      const n = counters.get(url) ?? 0;
      counters.set(url, n + 1);
      route = route[Math.min(n, route.length - 1)];
    }
    if (route === undefined) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
    if (typeof route === 'function') return route();
    if (typeof route === 'string') {
      const type = url.endsWith('.txt') ? 'text/plain' : 'text/html; charset=utf-8';
      return new Response(route, { status: 200, headers: { 'content-type': type } });
    }
    return new Response(route.body ?? '', { status: route.status ?? 200, headers: { 'content-type': 'text/html', ...route.headers } });
  };
  return { fetch, calls };
}

/** DNS stand-in: every name is a public address unless listed. */
export const publicLookup = async (host: string) => [{ address: host === 'evil.example' ? '169.254.169.254' : '93.184.215.14' }];
