import { describe, expect, it, vi } from 'vitest';
import { configFromForm, slugify, SLUG_RE } from '../visibility-forms';

describe('slugify', () => {
  it('turns a brand name into a folder-safe slug', () => {
    expect(slugify('KOKOMO House')).toBe('kokomo-house');
    expect(slugify('Zürcher  Käse & Co.')).toBe('zurcher-kase-co');
    expect(SLUG_RE.test(slugify('../../etc/passwd'))).toBe(true);
  });
});

describe('configFromForm', () => {
  const form = (prompts: unknown[]) => ({ name: 'Acme', aliases: [], domains: ['acme.ch'], competitors: [], prompts, runs: 3 });

  it('keeps the id of a question that stays and gives a new one a free id', () => {
    const first = configFromForm(form(['Wer baut Websites?', 'Wer hostet in der Schweiz?']), null);
    expect(first.prompts.map((p) => p.id)).toEqual(['p1', 'p2']);
    const second = configFromForm(form(['Wer hostet in der Schweiz?', 'Neue Frage?']), first);
    expect(second.prompts.find((p) => p.text === 'Wer hostet in der Schweiz?')?.id).toBe('p2');
    expect(second.prompts.find((p) => p.text === 'Neue Frage?')?.id).toBe('p3');
  });

  it('drops empty and repeated questions', () => {
    const config = configFromForm(form(['Eine Frage?', '  ', { text: 'Eine Frage?' }]), null);
    expect(config.prompts).toHaveLength(1);
  });
});

describe('fetch cache of the page analysis', () => {
  it('never caches a request that is not a GET', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (_input: unknown, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      return new Response(String(calls.length));
    });
    vi.resetModules();
    const { installFetch } = await import('../analyze');
    installFetch();
    const post = () => fetch('https://api.example.test/v1', { method: 'POST', body: '{}' }).then((r) => r.text());
    expect(await post()).toBe('1');
    expect(await post()).toBe('2');
    const get = () => fetch('https://example.test/page').then((r) => r.text());
    expect(await get()).toBe(await get());
    vi.unstubAllGlobals();
  });
});
