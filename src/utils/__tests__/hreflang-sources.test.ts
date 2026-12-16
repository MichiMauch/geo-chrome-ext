// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { hreflangFromLinkHeader } from '../hreflang-sources';
import { checkSitemap } from '../sitemap-check';
import { entryAlternates, readSitemap } from '../sitemap-xml';
import { checkReturnLinks } from '../language-versions';
import { extractPageData } from '../dom-helpers';
import { withHreflangSources } from '../hreflang-sources';
import { OnPageSeoAnalyzer } from '../../analyzers/on-page-seo';

const files = (map: Record<string, string>, log: string[] = []) =>
  (async (url: string) => {
    log.push(url);
    if (map[url] === 'THROW') throw new Error('response larger than 5242880 bytes');
    return url in map ? new Response(map[url]) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;
const alt = (l: string, href: string) => `<xhtml:link rel="alternate" hreflang="${l}" href="${href}"/>`;
const both = alt('de', 'https://x.ch/de/a') + alt('fr', 'https://x.ch/fr/a?x=1&amp;y=2');
const urlset = (body: string) => `<?xml version="1.0"?><urlset xmlns="s" xmlns:xhtml="x">${body}</urlset>`;

describe('readSitemap', () => {
  it('reads prefixed roots, CDATA, entities, comments and ignores image addresses', () => {
    const locs = (xml: string) => [...(readSitemap(xml)?.entries ?? [])].map((e) => e.loc);
    expect(locs(urlset('<url><image:image><image:loc>https://x.ch/i.jpg</image:loc></image:image><loc> https://x.ch/a?b=1&amp;c=&#50; </loc></url>'))).toEqual(['https://x.ch/a?b=1&c=2']);
    expect(locs('<s:urlset xmlns:s="s"><!-- <s:url><s:loc>old</s:loc></s:url> --><s:url><s:loc><![CDATA[https://x.ch/b]]></s:loc></s:url></s:urlset>')).toEqual(['https://x.ch/b']);
    expect(readSitemap('<!doctype html><html><body>404</body></html>')).toBeNull();
  });

  it('reads alternates in any attribute order', () => {
    expect(entryAlternates(`<xhtml:link href='https://x.ch/fr?a=1&amp;b=2' hreflang='fr' rel='alternate' />`)).toEqual([{ hreflang: 'fr', href: 'https://x.ch/fr?a=1&b=2' }]);
  });

  it('gets through a file of 30 MB quickly', () => {
    const entry = `<url><loc>https://x.ch/p/1</loc>${both.repeat(5)}</url>`;
    const big = urlset(entry.repeat(Math.ceil(30_000_000 / entry.length)));
    const start = Date.now();
    let n = 0;
    for (const _ of readSitemap(big)!.entries) n++;
    expect(n).toBeGreaterThan(30_000);
    expect(Date.now() - start).toBeLessThan(5_000);
  });
});

describe('hreflangFromLinkHeader', () => {
  it('reads alternates and skips other links', () => {
    expect(
      hreflangFromLinkHeader('</s.css>; rel=preload; as=style, <https://x.ch/fr>; rel="alternate"; hreflang="fr-CH", </it,a>; hreflang=it; rel=alternate; title="a, b; c"', 'https://x.ch/de')
    ).toEqual([
      { hreflang: 'fr-CH', href: 'https://x.ch/fr' },
      { hreflang: 'it', href: 'https://x.ch/it,a' },
    ]);
    expect(hreflangFromLinkHeader(null, 'https://x.ch/')).toEqual([]);
  });
});

describe('checkSitemap', () => {
  const robots = 'Sitemap: https://x.ch/s.xml';

  it('reads hreflang of the page and who names it', async () => {
    const r = await checkSitemap('https://x.ch/de/a', robots, files({ 'https://x.ch/s.xml': urlset(`<url><loc>https://x.ch/de/a</loc>${both}</url><url><loc>https://x.ch/fr/a?x=1&amp;y=2</loc>${both}</url>`) }));
    expect(r.hreflang).toEqual({
      alternates: [{ hreflang: 'de', href: 'https://x.ch/de/a' }, { hreflang: 'fr', href: 'https://x.ch/fr/a?x=1&y=2' }],
      linkedFrom: ['https://x.ch/fr/a?x=1&y=2'],
    });
  });

  it('opens the files for country and language of the page first', async () => {
    const log: string[] = [];
    const children = ['prod-et-EE_1', 'prod-de-CH_1', 'prod-de-CH_2', 'home-de-CH_1'].map((n) => `https://x.ch/${n}.xml`);
    const index = `<sitemapindex>${children.map((c) => `<sitemap><loc>${c}</loc></sitemap>`).join('')}</sitemapindex>`;
    const r = await checkSitemap('https://x.ch/ch/de/', robots, files({ 'https://x.ch/s.xml': index, 'https://x.ch/home-de-CH_1.xml': urlset('<url><loc>https://x.ch/ch/de/</loc><lastmod>2026-01-01</lastmod></url>') }, log));
    expect(r.listed).toBe(true);
    expect(log).toEqual(['https://x.ch/s.xml', 'https://x.ch/home-de-CH_1.xml']);
  });

  it('draws no conclusion from files it cannot read', async () => {
    await expect(checkSitemap('https://x.ch/a', robots, files({ 'https://x.ch/s.xml': 'THROW' }))).rejects.toThrow();
    const index = '<sitemapindex><sitemap><loc>https://x.ch/1.xml</loc></sitemap></sitemapindex>';
    expect((await checkSitemap('https://x.ch/a', robots, files({ 'https://x.ch/s.xml': index, 'https://x.ch/1.xml': 'THROW' }))).listed).toBeNull();
  });
});

describe('hreflang outside the page head', () => {
  const page = async (sitemap: object) => {
    const pd = await extractPageData(new DOMParser().parseFromString('<html lang="de"><body><nav><a href="/fr/a">FR</a></nav></body></html>', 'text/html'), 'https://x.ch/de/a', {
      llmsTxt: { exists: false },
      robotsTxt: { exists: false, allowedBots: {}, blockedBots: [], totalChecked: 0 },
    } as never);
    pd.sitemap = { exists: true, declaredInRobots: true, listed: true, pageLastmod: null, entries: 2, lastmodShare: 0, lastmodUniform: false, ...sitemap };
    return pd;
  };
  const criterion = (pd: Awaited<ReturnType<typeof page>>) => {
    const r = new OnPageSeoAnalyzer().analyze(pd);
    return { d: r.details.find((x) => x.criterionKey === 'criterion_hreflang'), recs: r.recommendations };
  };
  const inSitemap = { alternates: [{ hreflang: 'de', href: 'https://x.ch/de/a' }, { hreflang: 'fr', href: 'https://x.ch/fr/a' }], linkedFrom: ['https://x.ch/fr/a'] };

  it('counts the sitemap and the header, and names the source', async () => {
    const pd = await page({ hreflang: inSitemap });
    pd.hreflang = withHreflangSources(pd, '<https://x.ch/de/a>; rel="alternate"; hreflang="x-default"');
    const { d, recs } = criterion(pd);
    expect(d?.progress?.current).toBe(100);
    expect(d?.evidence).toContainEqual({ key: 'ev_hreflang_source', params: { sources: 'HTTP Link, sitemap.xml' } });
    expect(recs).not.toContain('hreflang_missing');
  });

  it('accepts the link back from the sitemap and never claims a missing one', async () => {
    const pd = await page({ hreflang: inSitemap });
    pd.hreflang = withHreflangSources(pd, null);
    const bare = async (url: string) => ({ status: 200, finalUrl: url, alternates: [] });
    const run = (linkedFrom: string[]) => checkReturnLinks(pd.hreflang, pd.url, null, { load: bare, fromServerHtml: true, linkedFrom });
    expect((await run(['https://x.ch/fr/a']))?.ok).toHaveLength(1);
    expect((await run([]))?.unchecked).toHaveLength(1);
  });

  it('does not report hreflang as missing when the page was not found in a sitemap that has it', async () => {
    expect(criterion(await page({ listed: null, hreflang: { alternates: [], linkedFrom: [] } })).d).toBeUndefined();
    expect(criterion(await page({ listed: null })).recs).toContain('hreflang_missing');
  });
});
