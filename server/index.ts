// The check service behind the address field on geo.mauch.rocks.
//   POST /v1/check   {"url": "example.com"} → CheckResult (JSON)
//   GET  /report/:id the full HTML report of a check, kept in memory for 24 h
//   GET  /health
// No accounts. Every check is stored for the internal dashboard (server/db.ts,
// 12 months, without the visitor's IP). Visitor IPs are used in memory for the
// rate limit only and never written anywhere.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { CheckError, normalizeUrl, runCheck, type CheckResult } from './check';
import { TtlCache, RateLimiter } from './store';
import { initDb, recordCheck } from './db';

const PORT = Number(process.env.PORT ?? 3000);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'https://geo.mauch.rocks,http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const HOUR = 60 * 60 * 1000;
const results = new TtlCache<CheckResult>(HOUR, 500); // same URL within an hour → no new run
const reports = new TtlCache<string>(24 * HOUR, 300);
const limiter = new RateLimiter(Number(process.env.CHECKS_PER_HOUR ?? 20), HOUR);
// Protects the sites being checked: fresh checks per target host and day
const perTarget = new RateLimiter(Number(process.env.CHECKS_PER_TARGET_DAY ?? 60), 24 * HOUR);

function clientIp(req: IncomingMessage): string {
  // Behind Cloudflare and Traefik; the socket address is the proxy
  const cf = req.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf) return cf;
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  return req.socket.remoteAddress ?? 'unknown';
}

function cors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
    res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.setHeader('access-control-max-age', '86400');
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit = 4096): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new CheckError('invalid_url', 'Request too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new CheckError('invalid_url', 'Invalid request.');
  }
}

const STATUS: Record<CheckError['code'], number> = {
  invalid_url: 400,
  blocked: 400,
  robots: 422,
  domain_limit: 429,
  unreachable: 422,
  http_error: 422,
  not_html: 422,
  timeout: 504,
  busy: 503,
  failed: 500,
};

async function handleCheck(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let url = '';
  let started = 0;
  try {
    const body = (await readJson(req)) as { url?: unknown } | null;
    url = normalizeUrl(body?.url);

    const cached = results.get(url);
    if (cached) {
      json(res, 200, { ...cached, cached: true });
      return recordCheck({ url, status: 'ok', cached: true, result: cached });
    }

    const ip = clientIp(req);
    if (!limiter.take(ip)) {
      res.setHeader('retry-after', String(Math.ceil(limiter.retryAfterMs(ip) / 1000)));
      return json(res, 429, { error: 'rate_limited', message: 'You have run a lot of checks. Please try again later.' });
    }

    const target = new URL(url).hostname.replace(/^www\./, '');
    if (!perTarget.take(target)) {
      return json(res, 429, { error: 'domain_limit', message: `${target} has been checked many times today. Please try again tomorrow.` });
    }

    started = Date.now();
    const { result, reportHtml } = await runCheck(url);
    results.set(url, result);
    reports.set(result.reportId, reportHtml);
    json(res, 200, { ...result, cached: false });
    recordCheck({ url, status: 'ok', cached: false, durationMs: Date.now() - started, result });
  } catch (err) {
    // Failed checks count too (blocked, robots.txt, unreachable …); invalid
    // input and rate limits never reach runCheck and are not recorded
    if (started && url && err instanceof CheckError) {
      recordCheck({ url, status: 'error', cached: false, durationMs: Date.now() - started, errorCode: err.code });
    }
    const e = err instanceof CheckError ? err : new CheckError('failed', 'The check failed. Please try again.');
    if (!(err instanceof CheckError)) console.error(err);
    json(res, STATUS[e.code], { error: e.code, message: e.message, ...(e.httpStatus ? { status: e.httpStatus } : {}) });
  }
}

function handleReport(id: string, res: ServerResponse): void {
  const html = reports.get(id);
  if (!html) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('This report has expired. Run the check again on https://geo.mauch.rocks/check');
    return;
  }
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, max-age=3600',
    // Reports are unlisted: keep them out of search engines
    'x-robots-tag': 'noindex, nofollow',
    'referrer-policy': 'no-referrer',
  });
  res.end(html);
}

const server = createServer((req, res) => {
  cors(req, res);
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (req.method === 'GET' && pathname === '/health') return json(res, 200, { ok: true });
  if (req.method === 'POST' && pathname === '/v1/check') return void handleCheck(req, res);
  const report = pathname.match(/^\/report\/([A-Za-z0-9_-]{16})$/);
  if (req.method === 'GET' && report) return handleReport(report[1], res);
  if (req.method === 'GET' && pathname === '/robots.txt') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('User-agent: *\nDisallow: /\n');
  }
  json(res, 404, { error: 'not_found' });
});

initDb();
server.requestTimeout = 90_000;
server.listen(PORT, () => console.log(`geo check service on :${PORT}`));
