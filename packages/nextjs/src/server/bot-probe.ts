import {
  isBlockedResponse,
  PROBE_BOTS,
  type BotAccessData,
} from '../core';

// Firewall check of the GEO analysis: does the CDN answer an AI crawler like a
// browser? The browser cannot send a crawler User-Agent, so the editor toolbar
// asks the server. Only paths of the own site, only for signed-in editors.

export type BotProbeOptions = {
  /** Public origin of the site, e.g. https://www.example.ch */
  origin: () => string | undefined;
  /**
   * Only editors may trigger the probe. Gets the request, so hosts that keep
   * their session in a cookie can check it; anything but true answers 401.
   */
  isAuthorized: (request: Request) => boolean | Promise<boolean>;
  /** Per crawler request. The requests run in parallel. */
  timeoutMs?: number;
  /** Results per path are reused this long, unless the client asks for fresh */
  cacheTtlMs?: number;
};

type Probe = { at: number; result: Promise<BotAccessData | null> };

const MAX_CACHE_ENTRIES = 200;

async function probe(url: URL, timeoutMs: number) {
  // One cache buster for all crawlers: each request misses the CDN cache, so
  // the answer comes from the firewall rules, not from a cached copy
  url.searchParams.set('_geo', Date.now().toString(36));

  const answers = await Promise.all(
    Object.entries(PROBE_BOTS).map(async ([bot, userAgent]) => {
      try {
        const response = await fetch(url, {
          headers: { 'user-agent': userAgent },
          cache: 'no-store',
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs),
        });
        response.body?.cancel().catch(() => {});
        return { bot, status: response.status, headers: response.headers };
      } catch {
        // Network error or timeout: says nothing about a block
        return null;
      }
    })
  );

  const checked: string[] = [];
  const blocked: BotAccessData['blocked'] = [];
  for (const answer of answers) {
    if (!answer) continue;
    checked.push(answer.bot);
    if (isBlockedResponse(answer.status, answer.headers)) {
      blocked.push({ bot: answer.bot, status: answer.status });
    }
  }
  return checked.length ? { checked, blocked } : null;
}

/**
 * Route handler for GET /api/geo/bot-probe?path=/some/page[&fresh=1].
 * Requests for the same path share one probe (in flight and for cacheTtlMs),
 * so several open tabs or a quick re-check don't render the page again.
 */
export function createBotProbeHandler({
  origin,
  isAuthorized,
  timeoutMs = 10_000,
  cacheTtlMs = 60_000,
}: BotProbeOptions) {
  const cache = new Map<string, Probe>();

  return async function GET(request: Request) {
    if ((await isAuthorized(request)) !== true) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const params = new URL(request.url).searchParams;
    const path = params.get('path') ?? '';
    const base = origin();
    if (!base || !path.startsWith('/') || path.startsWith('//')) {
      return Response.json({ error: 'Invalid path' }, { status: 400 });
    }
    const url = new URL(path, base);
    if (url.origin !== new URL(base).origin) {
      return Response.json({ error: 'Invalid path' }, { status: 400 });
    }

    const key = url.pathname + url.search;
    const now = Date.now();
    const cached = cache.get(key);
    const fresh = params.get('fresh') === '1';
    // A running probe is always shared; a finished one only within the TTL
    // and when the editor did not ask for a new check
    if (
      cached &&
      (cached.at === 0 || (!fresh && now - cached.at < cacheTtlMs))
    ) {
      return Response.json(await cached.result);
    }

    const entry: Probe = { at: 0, result: probe(url, timeoutMs) };
    cache.set(key, entry);
    let result: BotAccessData | null;
    try {
      result = await entry.result;
    } finally {
      entry.at = Date.now();
    }
    // Nothing reached the site: don't keep that, the next check tries again
    if (!result) cache.delete(key);

    if (cache.size > MAX_CACHE_ENTRIES) {
      // Drop finished probes, oldest first (Map keeps insertion order)
      const finished = Array.from(cache.keys()).filter(
        (k) => cache.get(k)?.at !== 0
      );
      for (const k of finished.slice(0, cache.size - MAX_CACHE_ENTRIES)) {
        cache.delete(k);
      }
    }

    return Response.json(result);
  };
}
