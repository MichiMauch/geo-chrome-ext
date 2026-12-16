// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { checkHreflangCode } from '../hreflang-codes';
import { checkLanguageRedirect, checkReturnLinks, languagesToTest, loadVersion } from '../language-versions';
import { extractHreflang, extractPageData } from '../dom-helpers';
import { OnPageSeoAnalyzer } from '../../analyzers/on-page-seo';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const link = (code: string, href: string) => `<link rel="alternate" hreflang="${code}" href="${href}">`;

// A site as a map of address → HTML, redirect or status
type Answer = { html?: string; status?: number; to?: string };
const site = (answer: (url: string, language: string) => Answer | undefined) =>
  (async (input: string, init?: RequestInit) => {
    const language = new Headers(init?.headers).get('accept-language') ?? '';
    let url = input;
    let a = answer(url, language);
    if (a?.to) {
      url = a.to;
      a = answer(url, language);
    }
    if (!a) throw new TypeError('network');
    const res = new Response(a.html ?? '', { status: a.status ?? 200, headers: { 'content-type': 'text/html' } });
    Object.defineProperty(res, 'url', { value: url });
    return res;
  }) as unknown as typeof fetch;

describe('checkHreflangCode', () => {
  const suggestion = (code: string, lang?: string, href?: string) => {
    const issue = checkHreflangCode(code, lang, href);
    return issue && `${issue.kind}:${issue.suggestion ?? ''}`;
  };

  it.each(['de', 'de-CH', 'fr-ch', 'zh-Hant', 'zh-Hant-TW', 'es-419', 'x-default', 'gsw', 'uk', 'uk-UA', 'ca', 'be', 'sv', 'ar', 'pt-BR', 'ca-FR'])(
    'accepts %s',
    (code) => expect(checkHreflangCode(code)).toBeNull()
  );

  it.each([
    ['ch', 'de-CH'], ['at', 'de-AT'], ['us', 'en-US'], ['gb', 'en-GB'], ['jp', 'ja-JP'], ['cn', 'zh-CN'], ['cz', 'cs-CZ'],
    ['dk', 'da-DK'], ['gr', 'el-GR'], ['ua', 'uk-UA'], ['mx', 'es-MX'], ['CH-de', 'de-CH'], ['ch-fr', 'fr-CH'], ['at-de', 'de-AT'], ['us-es', 'es-US'],
  ])('takes %s for a country and suggests %s', (code, meant) => expect(suggestion(code)).toBe(`country:${meant}`));

  it('uses the language of the target, or its path', () => {
    expect(suggestion('ch', 'fr')).toBe('country:fr-CH');
    expect(suggestion('ch', undefined, 'https://x.ch/it/a')).toBe('country:it-CH');
  });

  it('flags codes that are both only when the page speaks the language of the country', () => {
    expect(suggestion('be', 'nl')).toBe('country:nl-BE');
    expect(suggestion('ca', 'fr')).toBe('country:fr-CA');
    expect(suggestion('br', 'pt')).toBe('country:pt-BR');
    expect(suggestion('uk', 'en')).toBe('country:en-GB');
    for (const [code, lang] of [['be', 'be'], ['ca', 'ca'], ['ca', 'es'], ['cy', 'en'], ['sl', 'sl'], ['uk', 'uk'], ['ca-ES', 'ca']]) {
      expect(checkHreflangCode(code, lang), code).toBeNull();
    }
  });

  it('reports other broken values', () => {
    expect(suggestion('de_CH')).toBe('invalid:de-CH');
    expect(suggestion('en-UK')).toBe('invalid:en-GB');
    expect(suggestion('en-EU')).toBe('invalid:');
    expect(suggestion('deutsch')).toBe('invalid:');
    expect(suggestion('xx')).toBe('invalid:');
  });
});

describe('checkReturnLinks', () => {
  const own = 'https://x.ch/de/a';
  const all = link('de', own) + link('fr', 'https://x.ch/fr/a') + link('it', 'https://x.ch/it/a') + link('x-default', own);
  const run = (pages: Record<string, Answer>, options = {}, head = all) =>
    checkReturnLinks(extractHreflang(parse(`<head>${head}</head>`), own), own, null, {
      load: (url) => loadVersion(url, site((u) => pages[u])),
      fromServerHtml: true,
      ...options,
    });
  const codes = (list?: { hreflang: string }[]) => list?.map((v) => v.hreflang);

  it('tells versions with and without a link back', async () => {
    const r = await run({
      'https://x.ch/fr/a': { html: `<html lang="fr-CH"><head>${all}</head></html>` },
      'https://x.ch/it/a': { html: `<head>${link('it', 'https://x.ch/it/a')}</head>` },
    });
    expect([codes(r?.ok), codes(r?.missing), codes(r?.unchecked)]).toEqual([['fr'], ['it'], []]);
    expect(r?.languages).toEqual({ 'https://x.ch/fr/a': 'fr' });
  });

  it('claims nothing about versions it cannot read, but reports missing pages', async () => {
    const r = await run({ 'https://x.ch/fr/a': { status: 404 }, 'https://x.ch/it/a': { status: 403 } });
    expect(r?.missing).toEqual([{ hreflang: 'fr', href: 'https://x.ch/fr/a', status: 404 }]);
    expect(codes(r?.unchecked)).toEqual(['it']);
    const redirected = await run({ 'https://x.ch/fr/a': { to: 'https://x.ch/login' }, 'https://x.ch/login': { html: '<p>Login</p>' } });
    expect(codes(redirected?.unchecked)).toEqual(['fr', 'it']);
  });

  it('leaves other origins alone in the browser', async () => {
    const r = await run({ 'https://x.fr/a': { html: '' } }, { sameOriginOnly: true }, link('de', own) + link('fr', 'https://x.fr/a'));
    expect(codes(r?.unchecked)).toEqual(['fr']);
  });

  it('does not judge hreflang that is only added by JavaScript', async () => {
    const bare = { html: '<p>App</p>' };
    const pages = { [own]: bare, 'https://x.ch/fr/a': bare, 'https://x.ch/it/a': bare };
    expect(codes((await run(pages, { fromServerHtml: false }))?.unchecked)).toEqual(['fr', 'it']);
    expect(codes((await run(pages))?.missing)).toEqual(['fr', 'it']);
  });

  it('keeps versions apart that differ in the query only', async () => {
    const r = await checkReturnLinks(
      extractHreflang(parse(`<head>${link('de', 'https://x.ch/a?lang=de')}${link('fr', 'https://x.ch/a?lang=fr')}</head>`), 'https://x.ch/a?lang=de'),
      'https://x.ch/a?lang=de',
      null,
      { load: (url) => loadVersion(url, site(() => ({ html: `<head>${link('fr', 'https://x.ch/a?lang=fr')}</head>` }))), fromServerHtml: true }
    );
    expect(codes(r?.missing)).toEqual(['fr']);
  });
});

describe('checkLanguageRedirect', () => {
  it('sees a redirect by browser language', async () => {
    const r = await checkLanguageRedirect('https://x.ch/', ['de', 'fr'], site((url, l) => (url === 'https://x.ch/' ? { to: `https://x.ch/${l === 'fr' ? 'fr' : 'de'}/` } : { html: '<p>x</p>' })));
    expect(r?.kind).toBe('redirect');
    expect(r?.variants.map((v) => [v.language, v.url])).toEqual([['*', 'https://x.ch/de/'], ['de', 'https://x.ch/de/'], ['fr', 'https://x.ch/fr/']]);
  });

  it('sees another language at the same address', async () => {
    const r = await checkLanguageRedirect('https://x.ch/', ['de', 'fr'], site((_u, l) => ({ html: `<html lang="${l === 'fr' ? 'fr' : 'de-CH'}"></html>` })));
    expect(r?.kind).toBe('content');
  });

  it('asks for the language that was meant when hreflang names a country', async () => {
    const data = (...alternates: [string, string][]) => ({ alternates: alternates.map(([hreflang, href]) => ({ hreflang, href })), languageLinks: [] });
    const wrong = data(['ch', 'https://x.ch/de/a'], ['fr-CH', 'https://x.ch/fr/a'], ['x-default', 'https://x.ch/de/a']);
    expect(languagesToTest('de', wrong)).toEqual(['de', 'de', 'fr']);
    expect(languagesToTest('de', data(['ch', 'https://x.ch/fr/a'], ['xx', 'https://x.ch/b']))).toEqual(['de', 'fr']);
    expect(languagesToTest(undefined, undefined)).toEqual([]);
    const r = await checkLanguageRedirect('https://x.ch/de/a', languagesToTest('de', wrong), site((u, l) => (u === 'https://x.ch/de/a' && l === 'fr' ? { to: 'https://x.ch/fr/a' } : { html: '' })));
    expect(r?.kind).toBe('redirect');
  });

  it('stays silent on a plain redirect, rotating targets and errors', async () => {
    expect(await checkLanguageRedirect('https://x.ch/', ['de'], site((u) => (u === 'https://x.ch/' ? { to: 'https://x.ch/de/' } : { html: '' })))).toBeUndefined();
    let n = 0;
    expect(await checkLanguageRedirect('https://x.ch/', ['de'], site((u) => (u === 'https://x.ch/' ? { to: `https://x.ch/v${n++}` } : { html: '' })))).toBeUndefined();
    expect(await checkLanguageRedirect('https://x.ch/', ['de'], site(() => undefined))).toBeUndefined();
  });
});

describe('hreflang criterion with live data', () => {
  const analyze = async (html: string, extra: (pd: Awaited<ReturnType<typeof extractPageData>>) => void = () => {}) => {
    const pd = await extractPageData(parse(html), 'https://x.ch/de/a', {
      llmsTxt: { exists: false },
      robotsTxt: { exists: false, allowedBots: {}, blockedBots: [], totalChecked: 0 },
    } as never);
    extra(pd);
    const r = new OnPageSeoAnalyzer().analyze(pd);
    const d = r.details.find((x) => x.criterionKey === 'criterion_hreflang');
    return { score: d?.progress?.current, keys: d?.evidence?.map((e) => e.key), evidence: d?.evidence, recs: r.recommendations };
  };
  const good = `<html lang="de"><head>${link('de', '/de/a')}${link('fr', '/fr/a')}${link('x-default', '/de/a')}</head></html>`;
  const fr = { hreflang: 'fr', href: 'https://x.ch/fr/a' };

  it('names the country mix-up once', async () => {
    const r = await analyze(`<html lang="de"><head>${link('ch', '/de/a')}${link('x-default', '/de/a')}</head></html>`);
    expect(r.score).toBe(80);
    expect(r.keys).toEqual(['ev_hreflang_found', 'ev_hreflang_country']);
    expect(r.evidence?.[1].params?.codes).toBe('ch → de-CH');
  });

  it('halves the score when no version links back, and not for unchecked ones', async () => {
    const missing = await analyze(good, (pd) => (pd.hreflang!.returnLinks = { ok: [], missing: [fr], unchecked: [], languages: {} }));
    expect(missing.score).toBe(50);
    expect(missing.recs).toContain('hreflang_no_return');
    expect(missing.recs).not.toContain('hreflang_incomplete');
    const unchecked = await analyze(good, (pd) => (pd.hreflang!.returnLinks = { ok: [], missing: [], unchecked: [fr], languages: {} }));
    expect(unchecked.score).toBe(100);
    expect(unchecked.keys).toContain('ev_hreflang_return_unchecked');
  });

  it('mentions a language redirect without taking points', async () => {
    const r = await analyze(good, (pd) => (pd.languageRedirect = { url: 'https://x.ch/', kind: 'redirect', variants: [{ language: '*', url: 'https://x.ch/de' }] }));
    expect(r.score).toBe(100);
    expect(r.keys).toContain('ev_languageRedirect');
    expect(r.recs).toContain('language_redirect');
  });
});
