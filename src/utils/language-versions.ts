// What the page alone cannot show about its language versions: whether the
// others link back (without that, Google ignores hreflang), and whether the
// server sends visitors elsewhere depending on the browser language (Googlebot
// sends none and may never see the other versions).
//
// Every request that fails or lands somewhere else counts as "not checked",
// never as a finding.

import type { HreflangData, LanguageRedirectData, ReturnLinkData } from '../types/analysis';
import { extractHreflang } from './dom-helpers';
import { checkHreflangCode } from './hreflang-codes';
import { hreflangFromLinkHeader } from './hreflang-sources';
import { pageKey } from './sitemap-check';

const MAX_TARGETS = 8;
const TIMEOUT_MS = 10_000;

export interface LoadedVersion {
  status: number;
  finalUrl: string;
  alternates: HreflangData['alternates'];
  lang?: string;
}

/** Fetches a page as an anonymous visitor; null when nothing can be said. */
export async function loadVersion(
  url: string,
  fetchFn: typeof fetch = fetch,
  headers?: Record<string, string>
): Promise<LoadedVersion | null> {
  try {
    const res = await fetchFn(url, {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(headers ? { headers } : {}),
    });
    const finalUrl = res.url || url;
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return { status: res.status, finalUrl, alternates: [] };
    }
    const type = res.headers.get('content-type');
    if (type && !/html/i.test(type)) return null;
    // hreflang only counts in the head, and the body is what costs memory
    const html = await res.text();
    const headEnd = html.toLowerCase().lastIndexOf('</head');
    const doc = new DOMParser().parseFromString(headEnd > 0 ? html.slice(0, headEnd) : html, 'text/html');
    const alternates = [...extractHreflang(doc, finalUrl).alternates, ...hreflangFromLinkHeader(res.headers.get('link'), finalUrl)];
    const lang = doc.documentElement.getAttribute('lang')?.trim().toLowerCase().split(/[-_]/)[0];
    return { status: res.status, finalUrl, alternates, ...(lang ? { lang } : {}) };
  } catch {
    return null;
  }
}

// Like pageKey, but with the query: "?lang=fr" can be a version of its own
function addressKey(url: string): string | null {
  const key = pageKey(url);
  return key === null ? null : key + new URL(url).search;
}

export interface ReturnLinkOptions {
  load?: (url: string) => Promise<LoadedVersion | null>;
  // A web page can only read its own origin
  sameOriginOnly?: boolean;
  // The alternates come from the HTML the server sent, not from a rendered page
  fromServerHtml?: boolean;
  // Addresses whose sitemap entry names this page
  linkedFrom?: string[];
}

/** Fetches the versions the page names and looks for a link back. */
export async function checkReturnLinks(
  hreflang: HreflangData | undefined,
  pageUrl: string,
  canonical: string | null,
  options: ReturnLinkOptions = {}
): Promise<ReturnLinkData | undefined> {
  if (!hreflang || hreflang.alternates.length === 0) return undefined;
  const load = options.load ?? loadVersion;
  const ownUrls = [pageUrl, ...(canonical ? [canonical] : [])];
  const ownAddresses = new Set(ownUrls.map(addressKey));
  const ownPages = new Set(ownUrls.map(pageKey));

  const targets = new Map<string, { hreflang: string; href: string }>();
  for (const alternate of hreflang.alternates) {
    const key = addressKey(alternate.href);
    if (!key || ownAddresses.has(key)) continue;
    // Prefer the language over x-default as the name of a shared address
    const known = targets.get(key);
    if (!known || known.hreflang.toLowerCase() === 'x-default') targets.set(key, alternate);
  }
  if (targets.size === 0) return undefined;

  const linkedFrom = new Set((options.linkedFrom ?? []).map(addressKey));
  const result: ReturnLinkData = { ok: [], missing: [], unchecked: [], languages: {} };
  const withoutHreflang: ReturnLinkData['missing'] = [];
  const origin = new URL(pageUrl).origin;

  await Promise.all(
    [...targets].map(async ([key, target], i) => {
      const reachable = i < MAX_TARGETS && (!options.sameOriginOnly || new URL(target.href).origin === origin);
      const version = reachable ? await load(target.href).catch(() => null) : null;
      if (version?.status === 404 || version?.status === 410) {
        result.missing.push({ ...target, status: version.status });
        return;
      }
      if (linkedFrom.has(key)) {
        if (version?.lang) result.languages[target.href] = version.lang;
        result.ok.push(target);
        return;
      }
      // Redirected (login, language choice) or an error: not the page we asked for
      if (!version || version.status >= 400 || addressKey(version.finalUrl) !== key) {
        result.unchecked.push(target);
        return;
      }
      if (version.lang) result.languages[target.href] = version.lang;
      const samePath = ownPages.has(pageKey(target.href));
      const linksBack = version.alternates.some(
        (a) => ownAddresses.has(addressKey(a.href)) || (!samePath && ownPages.has(pageKey(a.href)))
      );
      if (linksBack) result.ok.push(target);
      else if (version.alternates.length === 0) withoutHreflang.push(target);
      else result.missing.push(target);
    })
  );

  // A version without any hreflang may add it by JavaScript. If this page does
  // so as well, the HTML from the server proves nothing.
  if (withoutHreflang.length > 0) {
    // With hreflang in the sitemap the other entry may stand in a file that
    // was not read, so its absence proves nothing either.
    const inSitemap = hreflang.sources?.includes('sitemap') ?? false;
    const own = options.fromServerHtml || inSitemap ? null : await load(pageUrl).catch(() => null);
    const provable = !inSitemap && (options.fromServerHtml || (own !== null && own.alternates.length > 0));
    (provable ? result.missing : result.unchecked).push(...withoutHreflang);
  }
  // Answers arrive in any order; the report keeps the order of the page
  const order = [...targets.values()].map((t) => t.href);
  for (const list of [result.ok, result.missing, result.unchecked]) list.sort((x, y) => order.indexOf(x.href) - order.indexOf(y.href));
  return result;
}

const primary = (code: string): string => code.toLowerCase().split(/[-_]/)[0];

/**
 * Requests the address without a language preference, in the page's language
 * and in another one, and compares where the requests end up. A difference is
 * confirmed by a second round, so rotating A/B tests do not count.
 */
export async function checkLanguageRedirect(
  url: string,
  languages: string[],
  fetchFn: typeof fetch = fetch
): Promise<LanguageRedirectData | undefined> {
  const tested = [...new Set([...languages.map(primary), 'en', 'de'])].filter((l) => /^[a-z]{2,3}$/.test(l)).slice(0, 2);
  // fetch always sends the header; "*" is "no preference"
  const preferences = ['*', ...tested];

  const round = async (): Promise<LanguageRedirectData | undefined> => {
    const loaded = await Promise.all(preferences.map((p) => loadVersion(url, fetchFn, { 'accept-language': p })));
    const variants = loaded.flatMap((v, i) =>
      v && v.status < 400 ? [{ language: preferences[i], url: v.finalUrl, ...(v.lang ? { lang: v.lang } : {}) }] : []
    );
    if (new Set(variants.map((v) => addressKey(v.url))).size > 1) return { url, kind: 'redirect', variants };
    if (new Set(variants.flatMap((v) => (v.lang ? [v.lang] : []))).size > 1) return { url, kind: 'content', variants };
    return undefined;
  };

  const first = await round();
  if (!first) return undefined;
  const second = await round();
  const print = (r: LanguageRedirectData) => JSON.stringify(r.variants.map((v) => [v.language, addressKey(v.url), v.lang]));
  return second && print(first) === print(second) ? first : undefined;
}

/** Page language first, then the languages of its other versions. */
export function languagesToTest(lang: string | undefined, hreflang: HreflangData | undefined): string[] {
  // "ch" asks for Chamorro, which no server redirects for: take what was meant
  const others = (hreflang?.alternates ?? []).flatMap((a) => {
    const issue = checkHreflangCode(a.hreflang, undefined, a.href);
    const code = issue ? issue.suggestion : a.hreflang;
    return code && primary(code) !== 'x' ? [primary(code)] : [];
  });
  return [...(lang ? [lang] : []), ...others];
}
