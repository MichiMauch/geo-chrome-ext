// @vitest-environment node
import { createServer, type Server } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertAllowedUrl, isBlockedIp, safeFetch } from '../safe-fetch';
import { assertRobotsAllow, CheckError, normalizeUrl, USER_AGENT } from '../check';
import { RateLimiter, TtlCache } from '../store';

describe('normalizeUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(normalizeUrl('example.com')).toBe('https://example.com/');
    expect(normalizeUrl('  www.example.com/path?q=1#top ')).toBe('https://www.example.com/path?q=1');
  });

  it('keeps http and https', () => {
    expect(normalizeUrl('http://example.com')).toBe('http://example.com/');
    expect(normalizeUrl('HTTPS://Example.com/A')).toBe('https://example.com/A');
  });

  it('rejects empty input, other schemes and hosts without a dot', () => {
    for (const bad of ['', '   ', 'ftp://example.com', 'javascript://x.y', 'localhost', 'intranet/page', 42, null]) {
      expect(() => normalizeUrl(bad)).toThrow(CheckError);
    }
  });
});

describe('isBlockedIp', () => {
  it('blocks loopback, private, link-local and metadata addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
      '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '[::1]', 'not-an-ip']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('allows public addresses', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111', '::ffff:1.1.1.1']) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });
});

describe('assertAllowedUrl', () => {
  it('rejects other ports, credentials, internal names and private IP literals', () => {
    for (const bad of ['http://example.com:8080/', 'https://user:pw@example.com/', 'http://127.0.0.1/', 'http://[::1]/',
      'http://foo.localhost/', 'http://printer.local/', 'file:///etc/passwd', 'http://2130706433/']) {
      expect(() => assertAllowedUrl(new URL(bad)), bad).toThrow();
    }
  });

  it('accepts standard ports', () => {
    expect(() => assertAllowedUrl(new URL('https://example.com:443/'))).not.toThrow();
    expect(() => assertAllowedUrl(new URL('http://example.com/'))).not.toThrow();
  });
});

describe('safeFetch', () => {
  // A local server stands in for an attacker's target inside the network
  let server: Server;
  let port: number;
  beforeAll(async () => {
    server = createServer((_req, res) => res.end('secret'));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('refuses to reach a loopback address', async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    await expect(safeFetch('http://127.0.0.1/')).rejects.toThrow();
  });

  it('refuses a hostname that resolves to loopback', async () => {
    // localtest.me style names resolve to 127.0.0.1; "localhost" is caught by name
    await expect(safeFetch('http://localhost/')).rejects.toThrow();
  });
});

describe('TtlCache', () => {
  it('expires entries and drops the oldest beyond the cap', () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, 2, () => now);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe(2);
    now = 1001;
    expect(cache.get('c')).toBeUndefined();
  });
});

describe('RateLimiter', () => {
  it('allows the limit per window and frees up afterwards', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect(limiter.take('ip')).toBe(true);
    expect(limiter.take('ip')).toBe(true);
    expect(limiter.take('ip')).toBe(false);
    expect(limiter.take('other')).toBe(true);
    expect(limiter.retryAfterMs('ip')).toBe(1000);
    now = 1001;
    expect(limiter.take('ip')).toBe(true);
  });
});

describe('assertRobotsAllow', () => {
  afterEach(() => vi.unstubAllGlobals());
  const robots = (body: string, status = 200) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));

  it('stops when robots.txt disallows PaulGEO', async () => {
    robots('User-agent: PaulGEO\nDisallow: /');
    await expect(assertRobotsAllow('https://example.com/a')).rejects.toMatchObject({ code: 'robots' });
  });

  it('honors the * group and path rules', async () => {
    robots('User-agent: *\nDisallow: /private/');
    await expect(assertRobotsAllow('https://example.com/private/x')).rejects.toMatchObject({ code: 'robots' });
    await expect(assertRobotsAllow('https://example.com/public')).resolves.toBeUndefined();
  });

  it('lets a specific group for PaulGEO override a blanket disallow', async () => {
    robots('User-agent: *\nDisallow: /\n\nUser-agent: PaulGEO\nAllow: /');
    await expect(assertRobotsAllow('https://example.com/')).resolves.toBeUndefined();
  });

  it('goes ahead without robots.txt or when it is unreachable', async () => {
    robots('not found', 404);
    await expect(assertRobotsAllow('https://example.com/')).resolves.toBeUndefined();
    robots('error', 503);
    await expect(assertRobotsAllow('https://example.com/')).resolves.toBeUndefined();
  });

  it('names the token and the explanation page in the user agent', () => {
    expect(USER_AGENT).toContain('PaulGEO/1.0');
    expect(USER_AGENT).toContain('https://geo.mauch.rocks/bot');
  });
});
