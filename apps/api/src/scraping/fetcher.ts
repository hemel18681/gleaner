import { assertPublicUrl, BlockedUrlError, Lookup } from './url-guard';

/**
 * Fetching one page politely and safely:
 * - one identifying User-Agent with a contact link, so site owners can reach us;
 * - a timeout, a size cap and an HTML-only check;
 * - retries with exponential backoff for 429 and 5xx, honouring Retry-After;
 * - redirects followed by hand, so each hop passes the private-address check.
 */

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export interface Sleeper {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realSleeper: Sleeper = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface FetchOptions {
  userAgent: string;
  fetch?: FetchFn;
  sleeper?: Sleeper;
  lookup?: Lookup;
  allowPrivate?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  maxAttempts?: number;
  /** Called for each hop, so redirects can be checked against robots.txt too. */
  isAllowed?: (url: string) => Promise<boolean>;
  /** Accept these content types besides HTML (robots.txt is text/plain). */
  accept?: 'html' | 'text';
}

export interface FetchedPage {
  url: string;
  finalUrl: string;
  status: number;
  body: string;
  bytes: number;
  attempts: number;
  durationMs: number;
}

export class FetchError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly retryable = false,
  ) {
    super(message);
  }
}

export class RobotsBlockedError extends Error {}

const MAX_REDIRECTS = 5;
const MAX_RETRY_AFTER_MS = 60_000;

/** Seconds or an HTTP date, per RFC 9110. */
export function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

/** 1 s, 2 s, 4 s… with up to 25% jitter so several runners don't retry in step. */
export function backoffMs(attempt: number, random = Math.random): number {
  const base = 1000 * 2 ** (attempt - 1);
  return Math.round(base + base * 0.25 * random());
}

async function readCapped(res: Response, maxBytes: number): Promise<{ text: string; bytes: number }> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new FetchError(`Page is larger than ${Math.round(maxBytes / 1e6)} MB`, res.status);
  if (!res.body) return { text: '', bytes: 0 };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new FetchError(`Page is larger than ${Math.round(maxBytes / 1e6)} MB`, res.status);
    }
    chunks.push(value);
  }
  return { text: new TextDecoder('utf-8').decode(Buffer.concat(chunks)), bytes };
}

function retryable(status: number) {
  return status === 408 || status === 429 || (status >= 500 && status !== 501);
}

async function attemptOnce(url: string, o: Required<Pick<FetchOptions, 'userAgent' | 'timeoutMs' | 'maxBytes'>> & FetchOptions) {
  const doFetch = o.fetch ?? fetch;
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current, { allowPrivate: o.allowPrivate, lookup: o.lookup });
    if (hop > 0 && o.isAllowed && !(await o.isAllowed(current))) {
      throw new RobotsBlockedError(`robots.txt does not allow ${current} (reached by a redirect)`);
    }
    const res = await doFetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(o.timeoutMs),
      headers: {
        'user-agent': o.userAgent,
        accept: o.accept === 'text' ? 'text/plain,*/*;q=0.5' : 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'accept-language': 'en',
      },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel().catch(() => undefined);
      current = new URL(res.headers.get('location')!, current).href;
      continue;
    }
    return { res, finalUrl: current };
  }
  throw new FetchError(`More than ${MAX_REDIRECTS} redirects`);
}

export async function fetchPage(url: string, options: FetchOptions): Promise<FetchedPage> {
  const o = { timeoutMs: 20_000, maxBytes: 5_000_000, maxAttempts: 3, ...options };
  const sleeper = o.sleeper ?? realSleeper;
  const started = sleeper.now();
  let lastError: unknown;

  for (let attempt = 1; attempt <= o.maxAttempts; attempt++) {
    try {
      const { res, finalUrl } = await attemptOnce(url, o);
      if (!res.ok) {
        const wait = parseRetryAfter(res.headers.get('retry-after'), sleeper.now());
        await res.body?.cancel().catch(() => undefined);
        const error = new FetchError(`The site answered ${res.status}`, res.status, retryable(res.status));
        if (!error.retryable || attempt === o.maxAttempts) throw error;
        lastError = error;
        await sleeper.sleep(Math.min(wait ?? backoffMs(attempt), MAX_RETRY_AFTER_MS));
        continue;
      }
      const type = (res.headers.get('content-type') ?? '').toLowerCase();
      const okType = o.accept === 'text' ? type.startsWith('text/') || type === '' : /text\/html|application\/xhtml\+xml/.test(type) || type === '';
      if (!okType) {
        await res.body?.cancel().catch(() => undefined);
        throw new FetchError(`Expected a web page but got ${type || 'an unknown type'}`, res.status);
      }
      const { text, bytes } = await readCapped(res, o.maxBytes);
      return { url, finalUrl, status: res.status, body: text, bytes, attempts: attempt, durationMs: sleeper.now() - started };
    } catch (err) {
      if (err instanceof BlockedUrlError || err instanceof RobotsBlockedError) throw err;
      if (err instanceof FetchError && !err.retryable) throw err;
      lastError = err;
      if (attempt === o.maxAttempts) break;
      await sleeper.sleep(backoffMs(attempt));
    }
  }
  if (lastError instanceof FetchError) throw lastError;
  const reason = lastError instanceof Error ? (lastError.name === 'TimeoutError' ? 'timed out' : lastError.message) : 'failed';
  throw new FetchError(`Could not load the page: ${reason}`, null, true);
}

/**
 * Spaces out requests to one host. Every caller waits for its turn, so two
 * scrapers aimed at the same site in one process still respect the delay.
 */
export class HostThrottle {
  private readonly nextAt = new Map<string, number>();

  constructor(private readonly sleeper: Sleeper = realSleeper) {}

  async wait(host: string, delayMs: number): Promise<number> {
    const now = this.sleeper.now();
    const at = Math.max(now, this.nextAt.get(host) ?? 0);
    this.nextAt.set(host, at + delayMs);
    const waitMs = at - now;
    if (waitMs > 0) await this.sleeper.sleep(waitMs);
    return waitMs;
  }
}
