// fetch for addresses typed in by strangers. Everything the analysis loads
// (the page, robots.txt, llms.txt, sitemaps, the bot probe) goes through here,
// so no request reaches the server's own network:
// - only http/https on the standard ports, no credentials in the URL
// - every resolved IP is checked at connect time (the lookup undici uses to
//   open the socket), so a DNS answer cannot change between check and connect
// - IP literals are checked before the request, since they skip the lookup
// - redirects are followed by hand and every hop is checked again
// - the body is capped, a slow server runs into a timeout
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

export const MAX_BODY_BYTES = 5 * 1024 * 1024;
export const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

export class BlockedAddressError extends Error {
  constructor(message = 'address not allowed') {
    super(message);
    this.name = 'BlockedAddressError';
  }
}

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) blocked.addSubnet(net, prefix, 'ipv6');

/** True for loopback, private, link-local, reserved and similar addresses. */
export function isBlockedIp(address: string): boolean {
  const ip = address.replace(/^\[|\]$/g, '');
  const family = isIP(ip);
  if (family === 0) return true;
  if (family === 4) return blocked.check(ip, 'ipv4');
  // IPv4-mapped (::ffff:10.0.0.1) and IPv4-compatible addresses carry a v4 address
  const mapped = ip.match(/^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blocked.check(mapped[1], 'ipv4');
  if (/^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, 'ipv6');
}

/** Throws unless the URL may be requested at all (scheme, port, credentials, IP literal). */
export function assertAllowedUrl(url: URL): void {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new BlockedAddressError(`scheme ${url.protocol}`);
  if (url.port && url.port !== '80' && url.port !== '443') throw new BlockedAddressError(`port ${url.port}`);
  if (url.username || url.password) throw new BlockedAddressError('credentials in URL');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isBlockedIp(host)) throw new BlockedAddressError(`address ${host}`);
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw new BlockedAddressError(`host ${host}`);
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

// Same signature as dns.lookup; undici passes it to net.connect.
function guardedLookup(hostname: string, options: { all?: boolean; family?: number }, callback: LookupCallback): void {
  dnsLookup(hostname, { all: true, family: options.family ?? 0 }, (err, addresses) => {
    if (err) return callback(err, []);
    if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
      return callback(Object.assign(new BlockedAddressError(`host ${hostname} resolves to a blocked address`), { code: 'EBLOCKED' }), []);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

const agent = new Agent({
  connect: { lookup: guardedLookup as never, timeout: 10_000 },
  headersTimeout: TIMEOUT_MS,
  bodyTimeout: TIMEOUT_MS,
});

async function readCapped(res: Awaited<ReturnType<typeof undiciFetch>>): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'));
  if (declared > MAX_BODY_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`response larger than ${MAX_BODY_BYTES} bytes`);
  }
  if (!res.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new Error(`response larger than ${MAX_BODY_BYTES} bytes`);
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** A fetch with the guards above; returns a standard Response whose url is the final hop. */
export const safeFetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  let url = new URL(String(input instanceof Request ? input.url : input));
  const method = (init?.method ?? 'GET').toUpperCase();
  const signal = init?.signal ?? AbortSignal.timeout(TIMEOUT_MS);

  for (let hop = 0; ; hop++) {
    assertAllowedUrl(url);
    const res = await undiciFetch(url, {
      method,
      headers: init?.headers as never,
      redirect: 'manual',
      signal,
      dispatcher: agent,
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {});
      if (hop >= MAX_REDIRECTS) throw new Error('too many redirects');
      url = new URL(location, url);
      continue;
    }
    const nullBody = method === 'HEAD' || res.status === 204 || res.status === 304;
    const body = nullBody ? null : await readCapped(res);
    const out = new Response(body as BodyInit | null, { status: res.status, statusText: res.statusText, headers: res.headers as never });
    Object.defineProperty(out, 'url', { value: url.href });
    return out;
  }
}) as typeof fetch;
