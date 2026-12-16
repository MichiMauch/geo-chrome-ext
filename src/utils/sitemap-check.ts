import type { SitemapData } from '../types/analysis';
import { elementText, entryAlternates, readSitemap } from './sitemap-xml';

// Sitemap check for the live analysis: is there a sitemap, does robots.txt
// point to it, is this page listed, and with a <lastmod>? Bing (the index
// behind Copilot and parts of ChatGPT Search) leans on lastmod to decide
// what to recrawl, and a sitemap is how new pages get found at all.
//
// Same-origin fetches from the page, like the sitemap batch. The walk is
// capped; when the cap is hit before the page turns up, "listed" stays
// unknown rather than "no".

const MAX_FILES = 30;
const MAX_DEPTH = 3;
// Characters read in one walk: two sitemaps of the maximum size (50 MB)
const MAX_CHARS = 100_000_000;
// lastmod values: when nearly all entries share one, the CMS writes the
// build time, not the content change, and search engines learn to ignore it.
const UNIFORM_MIN_ENTRIES = 10;
const UNIFORM_SHARE = 0.9;

// Same page regardless of scheme, www., trailing slash, query and hash
export function pageKey(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = decodeURI(u.pathname).replace(/\/+$/, '') || '/';
    return host + path;
  } catch {
    return null;
  }
}

function hostKey(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Sitemap: lines of a robots.txt body, absolute URLs only. */
export function sitemapsFromRobots(robotsTxt: string | undefined): string[] {
  if (!robotsTxt) return [];
  const urls: string[] = [];
  for (const line of robotsTxt.split(/\r?\n/)) {
    const m = line.replace(/#.*$/, '').match(/^\s*sitemap\s*:\s*(\S+)/i);
    if (m && /^https?:\/\//i.test(m[1])) urls.push(m[1]);
  }
  return urls;
}

// null: no sitemap there. 'unreadable': there may be one, but it could not be
// read (connection, size limit, gzip file), so nothing follows from it.
async function fetchSitemap(url: string, fetchFn: typeof fetch): Promise<string | null | 'unreadable'> {
  try {
    const res = await fetchFn(url, { credentials: 'omit' });
    if (!res.ok) return null;
    const text = await res.text();
    if (text.startsWith('\u001f') || (/\.gz$/i.test(url) && !text.trimStart().startsWith('<'))) return 'unreadable';
    return text;
  } catch {
    return 'unreadable';
  }
}

// Large sites split their sitemap by country, language and type. Files whose
// address shares the most words with the page path come first; among equals,
// types split into few files before those split into many.
function byRelevance(files: string[], pageUrl: string): string[] {
  const words = (url: string) => new URL(url).pathname.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const page = new Set(words(pageUrl));
  const family = (url: string) => url.replace(/\d+/g, '');
  const sizes = new Map<string, number>();
  for (const f of files) sizes.set(family(f), (sizes.get(family(f)) ?? 0) + 1);
  const score = new Map(files.map((f) => [f, new Set(words(f).filter((w) => page.has(w))).size]));
  return [...files].sort((a, b) => score.get(b)! - score.get(a)! || sizes.get(family(a))! - sizes.get(family(b))!);
}

/**
 * Bing Webmaster Tools verification: <meta name="msvalidate.01"> or
 * /BingSiteAuth.xml. Verification by DNS record cannot be seen, so a miss
 * proves nothing.
 */
export async function detectBingVerification(
  doc: Document,
  pageUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<'meta' | 'file' | null> {
  if (doc.querySelector('meta[name="msvalidate.01" i][content]')) return 'meta';
  try {
    const res = await fetchFn(new URL('/BingSiteAuth.xml', pageUrl).href, { credentials: 'omit' });
    if (res.ok && /<users>\s*<user>/i.test(await res.text())) return 'file';
  } catch {
    // unreachable: no statement
  }
  return null;
}

export async function checkSitemap(
  pageUrl: string,
  robotsTxt: string | undefined,
  fetchFn: typeof fetch = fetch
): Promise<SitemapData> {
  const origin = new URL(pageUrl).origin;
  const target = pageKey(pageUrl);
  const host = hostKey(pageUrl);
  const declared = sitemapsFromRobots(robotsTxt).filter((u) => hostKey(u) === host);
  const candidates = declared.length > 0 ? declared : [`${origin}/sitemap.xml`];

  const visited = new Set<string>();
  let found = false;
  let capped = false;
  let chars = 0;
  let entries = 0;
  let withLastmod = 0;
  const lastmodCounts = new Map<string, number>();
  let pageLastmod: string | null = null;
  // Google News sitemaps carry news:publication_date instead of lastmod
  let pagePublished: string | null = null;
  let listed = false;
  let usesHreflang = false;
  const alternates: { hreflang: string; href: string }[] = [];
  const linkedFrom: string[] = [];
  const pagePath = new URL(pageUrl).pathname.replace(/\/+$/, '');

  // A site often lists a page twice, e.g. in a news sitemap without lastmod
  // and in a regular one with it; the walk goes on until it has a lastmod.
  const visit = async (url: string, depth: number): Promise<void> => {
    if ((listed && pageLastmod) || visited.has(url)) return;
    if (visited.size >= MAX_FILES || chars >= MAX_CHARS) {
      capped = true;
      return;
    }
    visited.add(url);
    const text = await fetchSitemap(url, fetchFn);
    if (text === 'unreadable') capped = true;
    if (text === null || text === 'unreadable') return;
    chars += text.length;
    const sitemap = readSitemap(text);
    if (!sitemap) return;
    found = true;
    const children: string[] = [];
    for (const { kind, loc, block } of sitemap.entries) {
      if (kind === 'sitemap' || /\.xml(\.gz)?$/i.test(loc)) {
        if (hostKey(loc) === host) children.push(loc);
        continue;
      }
      entries++;
      const lastmod = elementText(block, `${sitemap.prefix}lastmod`);
      if (lastmod) {
        withLastmod++;
        const day = lastmod.slice(0, 10);
        lastmodCounts.set(day, (lastmodCounts.get(day) ?? 0) + 1);
      }
      const isPage = pageKey(loc) === target;
      if (isPage) {
        listed = true;
        pageLastmod ||= lastmod || null;
        pagePublished ||= elementText(block, 'news:publication_date') || null;
      }
      if (!block.includes('hreflang')) continue;
      usesHreflang = true;
      // Reading the links of every entry would take long on a large site
      if (!isPage && !block.includes(pagePath)) continue;
      const links = entryAlternates(block);
      if (isPage) alternates.push(...links);
      else if (links.some((l) => pageKey(l.href) === target)) linkedFrom.push(loc);
    }
    if (depth >= MAX_DEPTH) {
      if (children.length > 0) capped = true;
      return;
    }
    for (const child of byRelevance(children, pageUrl)) await visit(child, depth + 1);
  };

  for (const c of candidates) await visit(c, 0);

  // A sitemap that exists but cannot be read here is no missing sitemap
  if (!found && capped) throw new Error('sitemap not readable');

  const topLastmod = Math.max(0, ...lastmodCounts.values());
  return {
    exists: found,
    declaredInRobots: declared.length > 0,
    // Unknown when the walk stopped early without finding the page
    listed: listed ? true : capped ? null : false,
    pageLastmod: pageLastmod ?? pagePublished,
    entries,
    lastmodShare: entries > 0 ? withLastmod / entries : 0,
    lastmodUniform: withLastmod >= UNIFORM_MIN_ENTRIES && topLastmod / withLastmod >= UNIFORM_SHARE,
    ...(usesHreflang ? { hreflang: { alternates, linkedFrom } } : {}),
  };
}
