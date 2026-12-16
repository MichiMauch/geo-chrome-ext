// hreflang may stand in the page head, in the HTTP header "Link" or in the
// XML sitemap; for Google all three count the same.

import type { HreflangData, PageData } from '../types/analysis';

type Alternates = HreflangData['alternates'];

/** Link: <https://x.ch/fr>; rel="alternate"; hreflang="fr", <…>; … */
export function hreflangFromLinkHeader(header: string | null | undefined, baseUrl: string): Alternates {
  if (!header) return [];
  const out: Alternates = [];
  // Quoted values may contain commas and semicolons
  for (const [, target, params] of header.matchAll(/<([^>]*)>((?:\s*;\s*[\w*-]+\s*(?:=\s*(?:"[^"]*"|[^\s",;]+))?)*)/g)) {
    const param = (name: string) => params.match(new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^\\s",;]+))`, 'i'))?.slice(1).find(Boolean);
    const hreflang = param('hreflang')?.trim();
    if (!hreflang || !/(?:^|\s)alternate(?:\s|$)/i.test(param('rel') ?? '')) continue;
    try {
      out.push({ hreflang, href: new URL(target.trim(), baseUrl).href });
    } catch {
      // unparseable address: skip
    }
  }
  return out;
}

/** Adds what the HTTP header and the sitemap say to the links of the page head. */
export function withHreflangSources(pageData: PageData, linkHeader: string | null | undefined): HreflangData {
  const own = pageData.hreflang ?? { alternates: [], languageLinks: [] };
  const alternates: Alternates = [];
  const sources: NonNullable<HreflangData['sources']> = [];
  const seen = new Set<string>();
  const add = (source: (typeof sources)[number], list: Alternates) => {
    if (list.length > 0) sources.push(source);
    for (const a of list) {
      const key = `${a.hreflang.toLowerCase()} ${a.href}`;
      if (seen.has(key)) continue;
      seen.add(key);
      alternates.push(a);
    }
  };
  add('html', own.alternates);
  add('header', hreflangFromLinkHeader(linkHeader, pageData.url));
  add('sitemap', pageData.sitemap?.hreflang?.alternates ?? []);
  return { ...own, alternates, sources };
}
