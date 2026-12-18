import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Stops a scraper or webhook from being pointed at the server's own network
 * (cloud metadata at 169.254.169.254, a database on 10.x, localhost). Every hop of a
 * redirect is checked too. ALLOW_PRIVATE_TARGETS turns it off for local development.
 */
export class BlockedUrlError extends Error {}

export type Lookup = (host: string) => Promise<{ address: string }[]>;
const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true, verbatim: true });

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff');
  }
  return true;
}

export async function assertPublicUrl(
  raw: string,
  options: { allowPrivate?: boolean; lookup?: Lookup; httpsOnly?: boolean } = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError('Not a valid web address');
  }
  if (url.protocol !== 'https:' && (options.httpsOnly || url.protocol !== 'http:')) {
    throw new BlockedUrlError(options.httpsOnly ? 'Use an https address' : 'Only http and https addresses can be fetched');
  }
  if (url.username || url.password) throw new BlockedUrlError('Addresses with a user name or password are not allowed');
  if (options.allowPrivate) return url;

  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) {
    throw new BlockedUrlError('Private and local addresses are blocked');
  }
  const addresses = isIP(host) ? [host] : (await (options.lookup ?? defaultLookup)(host)).map((a) => a.address);
  if (!addresses.length) throw new BlockedUrlError(`Could not find ${host}`);
  if (addresses.some(isPrivateAddress)) throw new BlockedUrlError('Private and local addresses are blocked');
  return url;
}
