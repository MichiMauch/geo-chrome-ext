// One page through the same steps as the extension's live analysis, on the
// HTML the server sends (what a JS-less AI crawler sees): fetch → DOMParser →
// extractPageData → sitemap and Bing check → bot probe → X-Robots-Tag →
// runFullAnalysis. robots.txt, llms.txt and sitemaps are fetched once per
// origin and served from a cache for every further page of a run.
import { installDomGlobals } from './dom';
import { extractPageData } from '../src/utils/dom-helpers';
import { withXRobotsTag } from '../src/utils/x-robots-tag';
import { checkSitemap, detectBingVerification, pageKey } from '../src/utils/sitemap-check';
import { checkLanguageRedirect, checkReturnLinks, languagesToTest, loadVersion, type LoadedVersion } from '../src/utils/language-versions';
import { withHreflangSources } from '../src/utils/hreflang-sources';
import { PROBE_BOTS, isBlockedResponse } from '../src/utils/bot-access';
import { runFullAnalysis } from '../src/analyzers';
import type { BotAccessData, GEOAnalysisResult, HreflangData, LanguageRedirectData } from '../src/types/analysis';

export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

// --bot: fetch the page as one of the probe crawlers instead of a browser
export const BOT_UAS: Record<string, string> = Object.fromEntries(
  Object.entries(PROBE_BOTS).map(([bot, ua]) => [bot.toLowerCase(), ua])
);

const TIMEOUT_MS = 20_000;
// A firewall may leave a crawler's request hanging instead of refusing it
const PROBE_TIMEOUT_MS = 10_000;
// Side files kept in memory; a large site has sitemaps of 50 MB each
const MAX_CACHED_CHARS = 100_000_000;

export interface FetchedPage {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  html: string;
  xRobotsTag: string | null;
  linkHeader?: string | null;
}

export interface AnalyzeOptions {
  userAgent?: string;
  // Probe the page with AI-crawler User-Agents for CDN/firewall blocks
  botProbe?: boolean;
  // Asked before another language version is fetched (robots.txt of the check
  // service); a version it refuses counts as not checked
  mayFetch?: (url: string) => Promise<boolean>;
}

export class PageFetchError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

// Plain-text side files (robots.txt, llms.txt, sitemaps, BingSiteAuth.xml) are
// the same for every page of an origin. Cached per URL for one process.
let cachedChars = 0;
const sideFileCache = new Map<string, Promise<{ status: number; headers: [string, string][]; body: string }>>();

// The fetch of the process before anything is installed.
const nativeFetch: typeof fetch = globalThis.fetch;
let baseFetch: typeof fetch = nativeFetch;
let installedUa: string | null = null;

/** Replaces the global fetch the extractors use with a cached, UA-setting one. */
export function installFetch(userAgent: string = BROWSER_UA, fetchImpl: typeof fetch = baseFetch): void {
  baseFetch = fetchImpl;
  installedUa = userAgent;
  sideFileCache.clear();
  cachedChars = 0;
  botProbeCache.clear();
  versionCache.clear();
  languageRedirectCache.clear();
  globalThis.fetch = cachedFetch;
}

const withUa = (init?: RequestInit): RequestInit => {
  const headers = new Headers(init?.headers);
  if (!headers.has('user-agent')) headers.set('user-agent', installedUa ?? BROWSER_UA);
  if (!headers.has('accept-language')) headers.set('accept-language', 'de-CH,de;q=0.9,en;q=0.8');
  return { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), ...init, headers };
};

const cachedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  // The analysis only reads. Anything that writes is another client in this
  // process (an API call): it keeps the plain fetch, uncached and undressed.
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return nativeFetch(input, init);
  if (method === 'HEAD') return baseFetch(input, withUa(init));
  const url = String(input instanceof Request ? input.url : input);
  let entry = sideFileCache.get(url);
  if (!entry) {
    entry = baseFetch(url, withUa(init)).then(async (res) => ({
      status: res.status,
      headers: [...res.headers.entries()],
      body: await res.text(),
    }));
    // A failed request is not cached, the next page may try again
    entry.then(
      ({ body }) => {
        if (cachedChars + body.length > MAX_CACHED_CHARS) sideFileCache.delete(url);
        else cachedChars += body.length;
      },
      () => sideFileCache.delete(url)
    );
    sideFileCache.set(url, entry);
  }
  const { status, headers, body } = await entry;
  // Response forbids a body for these statuses
  const nullBody = status === 204 || status === 304;
  return new Response(nullBody ? null : body, { status, headers });
}) as typeof fetch;

export async function fetchPage(url: string, userAgent?: string): Promise<FetchedPage> {
  let res: Response;
  try {
    res = await baseFetch(url, withUa(userAgent ? { headers: { 'user-agent': userAgent } } : undefined));
  } catch (err) {
    throw new PageFetchError(url, 0, `${url}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const html = await res.text();
  if (!res.ok) throw new PageFetchError(url, res.status, `${url}: HTTP ${res.status}`);
  return {
    requestedUrl: url,
    finalUrl: res.url || url,
    status: res.status,
    html,
    xRobotsTag: res.headers.get('x-robots-tag'),
    linkHeader: res.headers.get('link'),
  };
}

// Same rule as the extension's probe: a 401/403/429/… (or a Cloudflare
// challenge) for a bot while the browser fetch got the page.
async function probeBots(pageUrl: string): Promise<BotAccessData | undefined> {
  const answers = await Promise.all(
    Object.entries(PROBE_BOTS).map(async ([bot, userAgent]) => {
      try {
        const res = await baseFetch(pageUrl, withUa({ headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }));
        res.body?.cancel().catch(() => {});
        return { bot, status: res.status, blocked: isBlockedResponse(res.status, res.headers) };
      } catch {
        return null; // network error: says nothing about a block
      }
    })
  );
  const reached = answers.filter((a) => a !== null);
  const checked = reached.map((a) => a.bot);
  const blocked = reached.filter((a) => a.blocked).map(({ bot, status }) => ({ bot, status }));
  return checked.length > 0 ? { checked, blocked } : undefined;
}

// Bot rules of a CDN apply to the whole origin as a rule; probing every page
// of a sitemap run would multiply the requests by five for nothing.
const botProbeCache = new Map<string, Promise<BotAccessData | undefined>>();

// In a run over a whole site every version is asked for by each of its
// siblings; what counts about it is small enough to keep.
const versionCache = new Map<string, Promise<LoadedVersion | null>>();

const uncachedFetch = ((input: RequestInfo | URL, init?: RequestInit) => baseFetch(input, withUa(init))) as typeof fetch;

function loadVersionOnce(url: string, mayFetch: AnalyzeOptions['mayFetch']): Promise<LoadedVersion | null> {
  let version = versionCache.get(url);
  if (!version) {
    version = (async () => (mayFetch && !(await mayFetch(url)) ? null : loadVersion(url, uncachedFetch)))();
    versionCache.set(url, version);
  }
  return version;
}

// Like the bot rules, a language redirect belongs to the site: one page per
// origin is enough. The address someone typed in ("example.ch") counts too, it
// is where such redirects usually sit.
const languageRedirectCache = new Map<string, Promise<LanguageRedirectData | undefined>>();

async function probeLanguageRedirect(page: FetchedPage, hreflang: HreflangData | undefined, lang?: string): Promise<LanguageRedirectData | undefined> {
  const languages = languagesToTest(lang, hreflang);
  const found = await checkLanguageRedirect(page.finalUrl, languages, uncachedFetch);
  if (found || page.requestedUrl === page.finalUrl) return found;
  // Google names a redirecting start page as a use of x-default
  const entry = pageKey(page.requestedUrl);
  if (hreflang?.alternates.some((a) => a.hreflang.toLowerCase() === 'x-default' && pageKey(a.href) === entry)) return undefined;
  return checkLanguageRedirect(page.requestedUrl, languages, uncachedFetch);
}

/** Analyzes HTML that was fetched (or read from a file) for the given URL. */
export async function analyzeHtml(page: FetchedPage, options: AnalyzeOptions = {}): Promise<GEOAnalysisResult> {
  installDomGlobals();
  if (globalThis.fetch !== cachedFetch) installFetch(options.userAgent);

  const doc = new DOMParser().parseFromString(page.html, 'text/html');
  const url = page.finalUrl;
  const pageData = await extractPageData(doc, url);

  const [sitemap, bingVerification] = await Promise.all([
    checkSitemap(url, pageData.robotsTxt.content).catch(() => undefined),
    detectBingVerification(doc, url).catch(() => null),
  ]);
  pageData.sitemap = sitemap && { ...sitemap, bingVerification };
  pageData.hreflang = withHreflangSources(pageData, page.linkHeader);

  if (options.botProbe !== false && /^https?:/.test(url)) {
    const origin = new URL(url).origin;
    let probe = botProbeCache.get(origin);
    if (!probe) {
      probe = probeBots(url).catch(() => undefined);
      botProbeCache.set(origin, probe);
    }
    pageData.botAccess = await probe;
  }

  if (/^https?:/.test(url)) {
    const origin = new URL(url).origin;
    let redirect = languageRedirectCache.get(origin);
    if (!redirect) {
      redirect = probeLanguageRedirect(page, pageData.hreflang, pageData.lang).catch(() => undefined);
      languageRedirectCache.set(origin, redirect);
    }
    const [returnLinks, languageRedirect] = await Promise.all([
      checkReturnLinks(pageData.hreflang, url, pageData.canonical.href, {
        load: (target) => loadVersionOnce(target, options.mayFetch),
        fromServerHtml: true,
        linkedFrom: sitemap?.hreflang?.linkedFrom,
      }).catch(() => undefined),
      redirect,
    ]);
    pageData.hreflang.returnLinks = returnLinks;
    pageData.languageRedirect = languageRedirect;
  }

  pageData.robotsMeta = withXRobotsTag(pageData.robotsMeta, page.xRobotsTag);
  return runFullAnalysis(pageData);
}

export async function analyzeUrl(url: string, options: AnalyzeOptions = {}): Promise<GEOAnalysisResult> {
  installDomGlobals();
  if (globalThis.fetch !== cachedFetch) installFetch(options.userAgent);
  const page = await fetchPage(url, options.userAgent);
  return analyzeHtml(page, options);
}
