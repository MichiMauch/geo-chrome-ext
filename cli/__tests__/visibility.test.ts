import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { main, setVisibilityAsk, type Io } from '../geo';
import {
  appAgreement,
  applyJudgement,
  audiencesOf,
  duplicatePages,
  ownPagesOf,
  sourceGroupsOf,
  sourceKindOf,
  type Classify,
  buildVisibilitySnapshot,
  changeOf,
  claimsOf,
  cleanSuggestion,
  daysOf,
  evaluateAnswer,
  evaluateAppCheck,
  intervalFor,
  intervalOf,
  mergeWave,
  topicsOf,
  wilson,
  firstMention,
  gapPages,
  normalizeDomain,
  parseVisibilityConfig,
  parseVisibilitySnapshot,
  runVisibility,
  VisibilityAbort,
  VisibilityConfigError,
  type Ask,
  type Judge,
  type RawAnswer,
  type VisibilityConfig,
} from '../visibility';
import { createAsk, createClassify, createJudge, createQuestions, readContent } from '../visibility-ask';
import { classifySources, collectEvidence, measuresCsv, measuresOf, missingAgainst, type CheckPage } from '../visibility-evidence';
import { renderMarkdown, stripMarkdown } from '../markdown';
import { formatVisibility, generateVisibilityHtml } from '../visibility-report';
import { comparable, generateClientReport, recommendationsOf, summaryOf } from '../visibility-client-report';

const CONFIG: VisibilityConfig = {
  brand: { name: 'Acme', aliases: ['Acme AG'], domains: ['acme.test'] },
  competitors: [
    { name: 'Globex', aliases: [], domains: ['globex.test'] },
    { name: 'Initech', aliases: [], domains: [] },
  ],
  prompts: [
    { id: 'p1', text: 'Wer baut Raketen?' },
    { id: 'p2', text: 'Wer baut Anvils?' },
  ],
  country: 'CH',
  runs: 2,
  recallRuns: 0,
};

const raw = (over: Partial<RawAnswer>): RawAnswer => ({
  text: '',
  queries: ['raketen'],
  results: [],
  citations: [],
  model: 'test-model',
  inputTokens: 100,
  outputTokens: 10,
  searches: 1,
  ...over,
});

function capture(): Io & { stdout: string[]; stderr: string[] } {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return { stdout, stderr, out: (s) => stdout.push(s), err: (s) => stderr.push(s) };
}

afterEach(() => setVisibilityAsk(null));

describe('config', () => {
  it('accepts short forms and fills defaults', () => {
    const config = parseVisibilityConfig(
      JSON.stringify({ brand: { name: 'Acme', domains: ['https://www.Acme.test/de'] }, competitors: ['Globex'], prompts: ['Eine Frage?', { id: 'x', text: 'Zweite?' }] })
    );
    expect(config.brand.domains).toEqual(['acme.test']);
    expect(config.competitors).toEqual([{ name: 'Globex', aliases: [], domains: [] }]);
    expect(config.prompts).toEqual([
      { id: 'p1', text: 'Eine Frage?' },
      { id: 'x', text: 'Zweite?' },
    ]);
    expect(config.runs).toBe(5);
    expect(config.recallRuns).toBe(3);
    expect(parseVisibilityConfig(JSON.stringify({ brand: 'Acme', prompts: [{ text: 'Eine Frage?', topic: ' Raketen ', source: 'Search Console' }], recallRuns: 0 })).prompts[0]).toEqual({ id: 'p1', text: 'Eine Frage?', topic: 'Raketen', source: 'Search Console' });
    expect(() => parseVisibilityConfig(JSON.stringify({ brand: 'Acme', prompts: ['a'], recallRuns: 21 }))).toThrow(/recallRuns/);
  });

  it('rejects what cannot be measured', () => {
    const bad = (value: unknown) => () => parseVisibilityConfig(JSON.stringify(value));
    expect(bad({ prompts: ['a'] })).toThrow(VisibilityConfigError);
    expect(bad({ brand: 'Acme', prompts: [] })).toThrow(/mindestens eine Frage/);
    expect(bad({ brand: 'Acme', competitors: ['acme'], prompts: ['a'] })).toThrow(/doppelt/);
    expect(bad({ brand: 'Acme', prompts: ['a'], runs: 0 })).toThrow(/runs/);
    expect(bad({ brand: { name: 'Acme', domains: ['not a domain'] }, prompts: ['a'] })).toThrow(/Domain/);
    expect(() => parseVisibilityConfig('{')).toThrow(/JSON/);
    expect(normalizeDomain('http://shop.acme.test:8080/x?y')).toBe('shop.acme.test');
  });
});

describe('a proposal from the assistant', () => {
  it('drops what cannot be used instead of failing', () => {
    const clean = cleanSuggestion({
      name: ' Acme ',
      aliases: ['Acme', 'Acme AG', 'Acme AG'],
      domains: ['https://www.acme.test/de', 'kein domain', 'acme.test'],
      country: 'ch',
      summary: ' Acme baut\nRaketen. ',
      audiences: [{ name: ' Einkauf ', description: 'Kauft | Anvils.\nOft.' }, { name: 'einkauf', description: 'doppelt' }, 'Medien', { description: 'ohne Namen' }],
      topics: [{ name: 'Anvils', description: 'Ambosse' }],
      prompts: ['Wer baut Raketen?', 'Ist Acme gut?', 'Lohnt sich acme.test?', ' ', 'Wer baut Raketen?', { text: 'Wer liefert | Anvils?', topic: 'Anvils', source: 'Suchanfragen', audience: 'EINKAUF' }, { text: 'Wer prüft Anvils?', audience: 'Unbekannt' }],
      competitors: [
        { name: 'Globex', domains: ['globex.test', 'acme.test'], aliases: [] },
        { name: 'acme', domains: [], aliases: [] },
        { name: 'Globex', domains: [], aliases: [] },
        { domains: ['x.test'] },
        'Initech',
      ],
    });
    expect(clean).toEqual({
      name: 'Acme',
      aliases: ['Acme AG'],
      domains: ['acme.test'],
      country: 'CH',
      summary: 'Acme baut Raketen.',
      audiences: [
        { name: 'Einkauf', description: 'Kauft Anvils. Oft.' },
        { name: 'Medien', description: '' },
      ],
      topics: [{ name: 'Anvils', description: 'Ambosse' }],
      // An audience is kept only in the agreed spelling; an unknown one is dropped, the question stays.
      prompts: [
        { text: 'Wer baut Raketen?', topic: '', source: '', audience: '' },
        { text: 'Wer liefert   Anvils?', topic: 'Anvils', source: 'Suchanfragen', audience: 'Einkauf' },
        { text: 'Wer prüft Anvils?', topic: '', source: '', audience: '' },
      ],
      competitors: [{ name: 'Globex', domains: ['globex.test'], aliases: [] }],
    });
    expect(cleanSuggestion({ name: 'Acme', country: 'Schweiz', prompts: ['Eine Frage?'] }).country).toBe('');
    expect(() => cleanSuggestion({ prompts: ['a'] })).toThrow(/Namen/);
    // The research step proposes audiences and topics; the questions come later, so none is fine.
    expect(cleanSuggestion({ name: 'Acme', prompts: ['Ist Acme gut?'] }).prompts).toEqual([]);
    expect(parseVisibilityConfig(JSON.stringify({ ...CONFIG, audiences: [{ name: 'Einkauf', description: 'Kauft.' }, 'Einkauf'] })).audiences).toEqual([{ name: 'Einkauf', description: 'Kauft.' }]);
  });
});

describe('reading an answer', () => {
  it('finds a name only as a whole word, in any case, across aliases and domains', () => {
    const brand = CONFIG.brand;
    expect(firstMention('Die ACME ist gut.', brand)).toBe(4);
    expect(firstMention('Acmeology ist ein Fach.', brand)).toBe(-1);
    expect(firstMention('Siehe acme.test für mehr.', brand)).toBe(6);
    expect(firstMention('Nichts davon.', brand)).toBe(-1);
    expect(firstMention('Die Dream  Production AG', { name: 'Dream Production' })).toBe(4);
  });

  it('ranks the brand among the tracked brands and tells cited from retrieved', () => {
    const entry = evaluateAnswer(
      raw({
        text: 'Globex ist bekannt, danach folgt Acme AG.',
        results: [
          { url: 'https://www.acme.test/raketen', title: 'Raketen' },
          { url: 'https://globex.test/', title: 'Globex' },
        ],
        citations: [
          { url: 'https://globex.test/', title: 'Globex' },
          { url: 'https://globex.test/', title: 'Globex' },
        ],
      }),
      CONFIG,
      1
    );
    expect(entry.mentioned).toEqual(['Globex', 'Acme']);
    expect(entry.brandRank).toBe(2);
    expect(entry.brandRetrieved).toBe(true);
    expect(entry.brandCited).toBe(false);
    expect(entry.cited).toHaveLength(1);
  });

  it('does not take a lookalike domain for the brand', () => {
    const entry = evaluateAnswer(raw({ text: 'x', citations: [{ url: 'https://notacme.test/', title: '' }, { url: 'https://shop.acme.test/', title: '' }] }), CONFIG, 1);
    expect(entry.brandCited).toBe(true);
    const other = evaluateAnswer(raw({ text: 'x', citations: [{ url: 'https://notacme.test/', title: '' }] }), CONFIG, 1);
    expect(other.brandCited).toBe(false);
  });

  it('collects text, queries, results and citations from the content blocks', () => {
    const read = readContent([
      { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'raketen schweiz' } },
      { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://acme.test/', title: 'Acme', encrypted_content: '', page_age: null }] },
      { type: 'web_search_tool_result', tool_use_id: 's2', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } },
      { type: 'text', text: 'Acme baut ', citations: null },
      { type: 'text', text: 'Raketen.', citations: [{ type: 'web_search_result_location', url: 'https://acme.test/', title: 'Acme', cited_text: 'Raketen', encrypted_index: '' }] },
    ] as never);
    expect(read).toEqual({
      text: 'Acme baut Raketen.',
      queries: ['raketen schweiz'],
      results: [{ url: 'https://acme.test/', title: 'Acme' }],
      citations: [{ url: 'https://acme.test/', title: 'Acme' }],
    });
  });
});

describe('a run', () => {
  const answersFor: Record<string, RawAnswer[]> = {
    'Wer baut Raketen?': [
      raw({ text: 'Acme und Globex.', citations: [{ url: 'https://acme.test/raketen', title: 'Raketen' }], results: [{ url: 'https://acme.test/raketen', title: 'Raketen' }] }),
      raw({ text: 'Nur Globex.', citations: [{ url: 'https://globex.test/r', title: 'G' }], results: [{ url: 'https://acme.test/raketen', title: 'Raketen' }] }),
    ],
    'Wer baut Anvils?': [
      raw({ text: 'Globex.', citations: [{ url: 'https://globex.test/anvils', title: 'Anvils' }, { url: 'https://wiki.test/anvil', title: 'Wiki' }] }),
      raw({ text: 'Globex wieder.', citations: [{ url: 'https://globex.test/anvils', title: 'Anvils' }] }),
    ],
  };
  const fakeAsk = (): Ask => {
    const taken: Record<string, number> = {};
    return async (prompt) => answersFor[prompt][(taken[prompt] = (taken[prompt] ?? 0) + 1) - 1];
  };

  it('adds up shares, domains, pages and gaps', async () => {
    const { answers, usage } = await runVisibility({ config: CONFIG, ask: fakeAsk(), concurrency: 1 });
    const snapshot = buildVisibilitySnapshot({ config: CONFIG, answers, usage, engine: { provider: 'test', model: 'm', tool: 't', effort: 'low', country: 'CH' }, analyzerVersion: 'test' });
    expect(snapshot.summary).toMatchObject({ answers: 4, errors: 0, visibility: 25, cited: 25, retrieved: 50, shareOfVoice: 20, mentions: { Acme: 1, Globex: 4, Initech: 0 } });
    expect(snapshot.prompts[0]).toMatchObject({ answered: 2, mentioned: 1, cited: 1, retrieved: 2, competitors: { Globex: 2, Initech: 0 } });
    expect(snapshot.domains[0]).toEqual({ domain: 'globex.test', owner: 'Globex', cited: 3, retrieved: 0 });
    expect(snapshot.domains.find((d) => d.domain === 'acme.test')).toEqual({ domain: 'acme.test', owner: 'Acme', cited: 1, retrieved: 2 });
    expect(snapshot.pages[0]).toMatchObject({ url: 'https://globex.test/anvils', cited: 2, prompts: ['p2'] });
    expect(snapshot.usage).toEqual({ inputTokens: 400, outputTokens: 40, searches: 4 });

    const gaps = gapPages(snapshot);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].prompt.id).toBe('p2');
    expect(gaps[0].pages.map((p) => p.url)).toEqual(['https://globex.test/anvils', 'https://wiki.test/anvil']);

    expect(parseVisibilitySnapshot(JSON.stringify(snapshot)).summary.visibility).toBe(25);
    expect(formatVisibility(snapshot)).toContain('25 %');
    const html = generateVisibilityHtml(snapshot);
    expect(html).toContain('Wer baut Anvils?');
    expect(html).toContain('https://globex.test/anvils');
  });

  it('keeps a failed answer out of the shares and stops on a broken key', async () => {
    let n = 0;
    const flaky: Ask = async () => {
      if (++n === 1) throw new Error('Ratenlimit');
      return raw({ text: 'Acme.' });
    };
    const { answers } = await runVisibility({ config: { ...CONFIG, prompts: [CONFIG.prompts[0]] }, ask: flaky, concurrency: 1 });
    const snapshot = buildVisibilitySnapshot({ config: { ...CONFIG, prompts: [CONFIG.prompts[0]] }, answers, usage: { inputTokens: 0, outputTokens: 0, searches: 0 }, engine: { provider: 'test', model: 'm', tool: 't', effort: 'low' }, analyzerVersion: 'test' });
    expect(snapshot.summary).toMatchObject({ answers: 1, errors: 1, visibility: 100 });
    expect(snapshot.prompts[0].answers[0].error).toBe('Ratenlimit');

    const noKey: Ask = async () => {
      throw new VisibilityAbort('Schlüssel ungültig');
    };
    await expect(runVisibility({ config: CONFIG, ask: noKey })).rejects.toThrow(VisibilityAbort);
  });

  it('runs from the command line: text, snapshot, HTML and report from a stored run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geo-vis-'));
    const configPath = join(dir, 'acme.json');
    writeFileSync(configPath, JSON.stringify({ brand: CONFIG.brand, competitors: CONFIG.competitors, prompts: CONFIG.prompts, runs: 5 }));
    setVisibilityAsk(fakeAsk());
    const io = capture();
    const code = await main(['visibility', configPath, '--runs', '2', '--recall-runs', '0', '--concurrency', '1', '--snapshot', join(dir, 'run.json'), '--html', join(dir, 'run.html'), '--label', 'test'], io);
    expect(code).toBe(0);
    expect(io.stdout.join('\n')).toContain('KI-Sichtbarkeit: Acme');
    expect(io.stderr).toHaveLength(4);
    const snapshot = parseVisibilitySnapshot(readFileSync(join(dir, 'run.json'), 'utf8'));
    expect(snapshot.runs).toBe(2);
    expect(snapshot.label).toBe('test');
    expect(readFileSync(join(dir, 'run.html'), 'utf8')).toContain('<h1 class="hero-title">Acme</h1>');

    const report = capture();
    expect(await main(['visibility', 'report', join(dir, 'run.json')], report)).toBe(0);
    expect(report.stdout.join('')).toContain('Marken im Vergleich');
  });

  it('answers a bad call with a usage error, not a stack trace', async () => {
    const io = capture();
    expect(await main(['visibility'], io)).toBe(2);
    expect(await main(['visibility', '/nicht/da.json'], io)).toBe(2);
    const dir = mkdtempSync(join(tmpdir(), 'geo-vis-'));
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ brand: 'Acme', prompts: [] }));
    expect(await main(['visibility', join(dir, 'bad.json')], io)).toBe(2);
    expect(io.stderr.join('\n')).toContain('mindestens eine Frage');
  });
});

describe('the customer report', () => {
  const engine = { provider: 'test', model: 'claude-opus-5-5', tool: 't', effort: 'low', country: 'CH' };
  const usage = { inputTokens: 0, outputTokens: 0, searches: 0 };
  const acme = { url: 'https://acme.test/raketen', title: 'Raketen' };
  const globex = { url: 'https://globex.test/anvils', title: 'Anvils' };
  const snapshotOf = (config: VisibilityConfig, perPrompt: Record<string, RawAnswer[]>, createdAt = '2026-12-09T10:00:00.000Z') =>
    buildVisibilitySnapshot({
      config,
      answers: new Map(config.prompts.map((p) => [p.id, perPrompt[p.id].map((a, i) => evaluateAnswer(a, config, i + 1))])),
      engine,
      usage,
      analyzerVersion: 'test',
      createdAt,
    });
  const config: VisibilityConfig = {
    ...CONFIG,
    prompts: [
      { id: 'missing', text: 'Frage ohne eigene Seite?' },
      { id: 'uncited', text: 'Frage mit gefundener Seite?' },
      { id: 'unstable', text: 'Frage mit schwankender Nennung?' },
      { id: 'third', text: 'Frage mit fremden Quellen?' },
      { id: 'strong', text: 'Frage, die sitzt?' },
    ],
  };
  const run = snapshotOf(config, {
    missing: [raw({ text: 'Globex.', citations: [globex], results: [globex] }), raw({ text: 'Globex.', citations: [globex], results: [globex] })],
    uncited: [raw({ text: 'Globex.', citations: [globex], results: [globex, acme] }), raw({ text: 'Globex.', citations: [globex], results: [acme] })],
    unstable: [raw({ text: 'Acme.', citations: [acme], results: [acme] }), raw({ text: 'Laut Quelle so.', citations: [acme], results: [acme] })],
    third: [raw({ text: 'Acme.', citations: [globex], results: [globex] }), raw({ text: 'Acme.', citations: [globex], results: [globex] })],
    strong: [raw({ text: 'Acme.', citations: [acme], results: [acme] }), raw({ text: 'Acme.', citations: [acme], results: [acme] })],
  });

  it('derives each recommendation from where the brand drops out', () => {
    const recs = recommendationsOf(run);
    expect(recs.map((r) => r.key)).toEqual(['missing', 'uncited', 'unstable', 'third-party', 'sources']);
    const by = Object.fromEntries(recs.map((r) => [r.key, r]));
    expect(by.missing.prompts.map((p) => p.id)).toEqual(['missing']);
    expect(by.missing.links).toEqual([globex]);
    expect(by.uncited.prompts.map((p) => p.id)).toEqual(['uncited']);
    expect(by.uncited.links).toEqual([acme]);
    expect(by.unstable.prompts.map((p) => p.id)).toEqual(['unstable']);
    expect(by['third-party'].prompts.map((p) => p.id)).toEqual(['third']);
    expect(by.sources.text).toContain('globex.test (6 von 10 Antworten, Globex)');
  });

  it('has nothing to fix when every answer names and cites the brand', () => {
    const fine = snapshotOf({ ...config, prompts: [config.prompts[4]] }, { strong: [raw({ text: 'Acme.', citations: [acme], results: [acme] })] });
    expect(recommendationsOf(fine).map((r) => r.key)).toEqual(['hold']);
  });

  it('judges cited and retrieved only when the brand has a domain', () => {
    const noDomain = snapshotOf({ ...config, brand: { name: 'Acme' } }, Object.fromEntries(config.prompts.map((p) => [p.id, [raw({ text: 'Globex.', citations: [globex] })]])));
    expect(recommendationsOf(noDomain).map((r) => r.key)).toEqual(['hold', 'sources']);
    const html = generateClientReport(noDomain);
    expect(html).not.toContain('>Zitiert<');
    expect(summaryOf(noDomain).join(' ')).not.toContain('Quelle');
  });

  it('sums the run up in words and compares only what is comparable', () => {
    const lines = summaryOf(run);
    expect(lines[0]).toBe('Acme wird in 50 % der Antworten genannt (5 von 10). Weil Antworten schwanken, liegt der wahre Wert mit hoher Sicherheit zwischen 19 und 81 %.');
    expect(lines[1]).toBe('Damit liegt die Marke vor allen beobachteten Mitbewerbern; am nächsten kommt Globex mit 40 %.');
    expect(lines[2]).toBe('Bei 2 von 5 Fragen nennt jede Antwort die Marke, bei 2 keine einzige.');
    expect(lines[3]).toContain('In 40 % der Antworten dient eine Seite von Acme als Quelle');

    const before = snapshotOf(config, Object.fromEntries(config.prompts.map((p) => [p.id, [raw({ text: 'Globex.' }), raw({ text: 'Globex.' })]])), '2026-11-09T10:00:00.000Z');
    expect(comparable(run, before)).toBe(true);
    // Five questions with two answers each: a jump from 0 to 50 % is still within what such a small sample can show.
    expect(summaryOf(run, before)[1]).toBe('Bei der letzten Messung vom 9. November 2026 waren es 0 %. Der Unterschied von 50 Prozentpunkten liegt innerhalb der Schwankung der Antworten und ist noch keine Veränderung.');
    expect(generateClientReport(run, { previous: before })).toContain('+50 Punkte, innerhalb der Schwankung');

    const otherQuestions = snapshotOf({ ...config, prompts: [config.prompts[0]] }, { missing: [raw({ text: 'Globex.' })] });
    expect(comparable(run, otherQuestions)).toBe(false);
    expect(generateClientReport(run, { previous: otherQuestions })).not.toContain('seit der letzten Messung');
    expect(summaryOf(run, otherQuestions)[1]).toContain('haben sich die Fragen geändert');
    const otherModel = { ...before, engine: { ...engine, model: 'claude-haiku-5-5' } };
    expect(comparable(run, otherModel)).toBe(false);
    expect(summaryOf(run, otherModel)[1]).toBe('Die letzte Messung vom 9. November 2026 lief mit einem anderen Modell (Claude Haiku 5.5). Die Werte sind deshalb nicht vergleichbar.');
  });

  it('renders the report with sender, caveat and escaped content', () => {
    const html = generateClientReport(run);
    for (const part of ['<h1>Acme.</h1>', 'Das Wichtigste.', 'Was wir empfehlen.', 'So haben wir gemessen.', 'Claude Opus 5.5', 'NETNODE AG', 'Hirschengraben 43', "font-family: 'Poppins'", 'Diese Auswertung beruht auf 10 Antworten zu 5 Fragen, erhoben an einem Tag. Für eine belastbare Messung fehlen noch: mindestens zehn Fragen, mindestens fünfzig Antworten, Antworten von mehreren Tagen.', 'Bandbreite 19–81 %', 'Alle Fragen.']) expect(html).toContain(part);
    const evil = snapshotOf({ ...config, brand: { name: '<script>x</script>', domains: ['acme.test'] }, prompts: [{ id: 'strong', text: 'Frage <b>?' }] }, { strong: [raw({ text: '<img onerror=1>' })] });
    const evilHtml = generateClientReport(evil);
    expect(evilHtml).not.toContain('<script>x');
    expect(evilHtml).not.toContain('<img onerror');
    expect(evilHtml).not.toContain('Frage <b>');
  });

  it('comes out of the command line and the local UI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geo-kb-'));
    writeFileSync(join(dir, 'run.json'), JSON.stringify(run));
    const io = capture();
    expect(await main(['visibility', 'report', join(dir, 'run.json'), '--client'], io)).toBe(0);
    expect(io.stdout.join('')).toContain('Was wir empfehlen.');
    expect(await main(['visibility', 'report', join(dir, 'run.json'), '--client', '--previous', join(dir, 'fehlt.json')], capture())).toBe(2);
  });
});

describe('an answer as HTML', () => {
  it('renders the Markdown answers use and lets no HTML through', () => {
    const html = renderMarkdown('Zuerst.\nZweite Zeile.\n\n## Titel\n- **Acme (Bern):** baut *Raketen*, siehe [Seite](https://acme.test/x)\n  und mehr\n- `code` <img onerror=1>\n\n1. eins\n2. zwei\n\n| A | B |\n|---|---|\n| 1 | **2** |\n\n[böse](javascript:alert(1)) 2 * 3 * 4');
    expect(html).toBe(
      '<div class="md"><p>Zuerst.<br>Zweite Zeile.</p><h4>Titel</h4><ul><li><strong>Acme (Bern):</strong> baut <em>Raketen</em>, siehe <a href="https://acme.test/x" rel="noopener nofollow">Seite</a> und mehr</li><li><code>code</code> &lt;img onerror=1&gt;</li></ul><ol><li>eins</li><li>zwei</li></ol><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td><strong>2</strong></td></tr></table><p>[böse](javascript:alert(1)) 2 * 3 * 4</p></div>'
    );
    expect(stripMarkdown('## Titel\n- **Acme** und [Seite](https://acme.test)')).toBe('Titel\n· Acme und Seite');
  });
});

describe('how sure a share is', () => {
  it('gives the range a share could lie in', () => {
    const [low, high] = wilson(0.8, 10);
    expect([Math.round(low * 100), Math.round(high * 100)]).toEqual([49, 94]);
    expect(wilson(0.5, 0)).toEqual([0, 1]);
    expect(intervalOf([])).toBeNull();
  });

  it('counts answers to the same question for less than answers to different ones', () => {
    // Ten answers, but four questions always say yes and one always no: five independent facts, not ten.
    const clustered = intervalOf([{ k: 0, n: 2 }, { k: 2, n: 2 }, { k: 2, n: 2 }, { k: 2, n: 2 }, { k: 2, n: 2 }])!;
    expect(clustered).toMatchObject({ share: 80, low: 38, high: 96 });
    expect(clustered.n).toBeCloseTo(5);
    // Ten questions asked once are ten facts.
    expect(intervalOf(Array.from({ length: 10 }, (_, i) => ({ k: i < 8 ? 1 : 0, n: 1 })))).toMatchObject({ share: 80, low: 49, high: 94 });
    // Nothing but yes: whether repeated answers differ at all is unknown, so only the questions count.
    expect(intervalOf(Array.from({ length: 5 }, () => ({ k: 2, n: 2 })))!.n).toBeCloseTo(5);
  });

  it('calls a difference a change only beyond that range', () => {
    const many = (k: number) => intervalOf(Array.from({ length: 20 }, (_, i) => ({ k: i < k ? 1 : 0, n: 1 })))!;
    expect(changeOf(many(16), many(4))).toMatchObject({ delta: 60, clear: true });
    expect(changeOf(many(11), many(9))).toMatchObject({ delta: 10, clear: false });
    expect(changeOf(many(4), many(16))).toMatchObject({ delta: -60, clear: true });
  });
});

describe('recall, the second reading and waves', () => {
  const config: VisibilityConfig = { ...CONFIG, competitors: [{ name: 'Globex', domains: ['globex.test'] }, { name: 'Enigma' }], runs: 2, recallRuns: 1 };
  const order: string[] = [];
  const ask: Ask = async (prompt, mode = 'search') => {
    order.push(`${mode}:${prompt}`);
    if (mode === 'recall') return raw({ text: prompt.includes('Raketen') ? 'Acme baut Raketen.' : 'Das weiss ich nicht.', queries: [], searches: 0 });
    return raw({ text: prompt.includes('Raketen') ? 'Acme ist die beste Wahl, Umbrella eine Alternative. Das bleibt ein Enigma.' : 'Globex. Von Acme ist abzuraten.', citations: [{ url: 'https://globex.test/a', title: 'A' }] });
  };
  const judge: Judge = async ({ answer, found }) => ({
    brands: found.map((name) => ({ name, kind: name === 'Enigma' ? ('other' as const) : name === 'Acme' && answer.includes('abzuraten') ? ('negative' as const) : ('recommended' as const) })),
    others: ['Umbrella', 'umbrella', 'Globex', 'Erfunden AG'],
    claims: ['Acme baut Raketen.', ' '],
    inputTokens: 5,
    outputTokens: 1,
  });
  let day = 0;
  const now = () => `2026-12-0${1 + day}T10:00:00.000Z`;
  const engine = { provider: 'test', model: 'm', tool: 't', effort: 'low' };

  it('asks round the questions, with and without search, and reads every answer twice', async () => {
    order.length = 0;
    const { answers, recall, usage } = await runVisibility({ config, ask, judge, concurrency: 1, now });
    expect(order).toEqual(['search:Wer baut Raketen?', 'search:Wer baut Anvils?', 'search:Wer baut Raketen?', 'search:Wer baut Anvils?', 'recall:Wer baut Raketen?', 'recall:Wer baut Anvils?']);
    expect(usage.inputTokens).toBe(6 * 105);

    const first = answers.get('p1')![0];
    // "Enigma" is only a word here; a brand the judge adds counts when the answer holds it and it is not tracked.
    expect(first.mentioned).toEqual(['Acme']);
    expect(first).toMatchObject({ brandKind: 'recommended', others: ['Umbrella'], claims: ['Acme baut Raketen.'], askedAt: '2026-12-01T10:00:00.000Z' });
    expect(answers.get('p2')![0]).toMatchObject({ brandKind: 'negative', kinds: { Globex: 'recommended', Acme: 'negative' } });
    expect(recall.get('p1')![0]).toMatchObject({ recall: true, brandRank: 1 });
    expect(recall.get('p1')![0].others).toBeUndefined();

    const s = buildVisibilitySnapshot({ config, answers, recall, usage, engine, analyzerVersion: 'test', createdAt: now() });
    expect(s.summary).toMatchObject({ answers: 4, visibility: 100, kinds: { recommended: 2, mentioned: 0, negative: 2 }, discovered: [{ name: 'Umbrella', answers: 2 }], recall: { answers: 2, visibility: 50 } });
    expect(s.prompts[0].recall).toMatchObject({ answered: 1, mentioned: 1 });
    expect(s.recallRuns).toBe(1);
    expect(intervalFor(s, 'recall')).toMatchObject({ share: 50 });
    expect(claimsOf(s).map((c) => [c.text, c.promptId, c.run])).toEqual([['Acme baut Raketen.', 'p1', 1]]);
    expect(claimsOf(s)[0].id).toMatch(/^c[0-9a-z]+$/);
    expect(formatVisibility(s)).toContain('Ohne Suche');
  });

  it('keeps the plain answer when the second reading fails', async () => {
    const broken: Judge = async () => {
      throw new Error('kaputt');
    };
    const { answers } = await runVisibility({ config: { ...config, recallRuns: 0, runs: 1 }, ask, judge: broken, concurrency: 1 });
    expect(answers.get('p1')![0]).toMatchObject({ judgeError: 'kaputt', mentioned: ['Acme', 'Enigma'] });
    const abort: Judge = async () => {
      throw new VisibilityAbort('kein Guthaben');
    };
    await expect(runVisibility({ config, ask, judge: abort })).rejects.toThrow('kein Guthaben');
  });

  it('adds a wave from another day to a run', async () => {
    day = 0;
    const first = await runVisibility({ config, ask, judge, concurrency: 1, now });
    const s = { ...buildVisibilitySnapshot({ config, ...first, engine, analyzerVersion: 'test', createdAt: now() }), assessment: { text: 'Bleibt.', updatedAt: now() } };
    day = 2;
    const wave = await runVisibility({ config: { ...config, runs: 3 }, ask, judge, concurrency: 1, now, existing: (id, mode) => (mode === 'recall' ? s.prompts.find((p) => p.id === id)!.recall!.answers.length : s.prompts.find((p) => p.id === id)!.answers.length) });
    const merged = mergeWave(s, wave);
    expect(merged.runs).toBe(5);
    expect(merged.recallRuns).toBe(2);
    expect(merged.prompts[0].answers.map((a) => a.run)).toEqual([1, 2, 3, 4, 5]);
    expect(merged.summary.answers).toBe(10);
    expect(daysOf(merged)).toEqual(['2026-12-01', '2026-12-03']);
    expect(merged.usage.inputTokens).toBe(first.usage.inputTokens + wave.usage.inputTokens);
    expect(merged.createdAt).toBe(s.createdAt);
    expect(merged.assessment?.text).toBe('Bleibt.');
  });

  it('reads topics together and compares an answer from the app', () => {
    const topical: VisibilityConfig = { ...CONFIG, prompts: [{ id: 'a', text: 'Wer baut Raketen?', topic: 'Raketen' }, { id: 'b', text: 'Raketenbauer gesucht', topic: 'Raketen' }, { id: 'c', text: 'Wer baut Anvils?' }] };
    const s = buildVisibilitySnapshot({
      config: topical,
      answers: new Map([
        ['a', [evaluateAnswer(raw({ text: 'Acme.' }), topical, 1), evaluateAnswer(raw({ text: 'Acme.' }), topical, 2)]],
        ['b', [evaluateAnswer(raw({ text: 'Globex.' }), topical, 1), evaluateAnswer(raw({ text: 'Acme.' }), topical, 2)]],
        ['c', [evaluateAnswer(raw({ text: 'Globex.' }), topical, 1)]],
      ]),
      engine,
      usage: { inputTokens: 0, outputTokens: 0, searches: 0 },
      analyzerVersion: 'test',
    });
    expect(topicsOf(s).map((t) => [t.topic, t.mentioned, t.answered])).toEqual([['Raketen', 3, 4], ['', 0, 1]]);
    const check = (promptId: string, text: string) => evaluateAppCheck(s, { promptId, app: 'Claude-App', text, checkedAt: 'x' });
    expect(check('a', 'Die Acme AG baut sie.')).toMatchObject({ brandMentioned: true, mentioned: ['Acme'] });
    // a: API mostly names the brand, the app too. c: API never does, the app does. b: a tie counts as named.
    expect(appAgreement({ ...s, appChecks: [check('a', 'Acme.'), check('c', 'Acme.'), check('b', 'Globex.'), check('weg', 'Acme.')] })).toEqual({ checked: 3, agree: 1 });
  });

  it('sends no search tool for recall and reads the judge call', async () => {
    const calls: Record<string, unknown>[] = [];
    const client = {
      beta: {
        messages: {
          create: async (params: Record<string, unknown>) => {
            calls.push(params);
            if (params.tool_choice) return { content: [{ type: 'tool_use', name: 'submit_reading', input: { brands: [{ name: 'Acme', kind: 'mentioned' }], others: ['Umbrella', 7], claims: 'kein Feld' } }], usage: { input_tokens: 9, output_tokens: 2 }, stop_reason: 'tool_use', model: 'm' };
            return { content: [{ type: 'text', text: 'Acme.', citations: null }], usage: { input_tokens: 3, output_tokens: 1 }, stop_reason: 'end_turn', model: 'm' };
          },
        },
      },
    } as never;
    const askReal = createAsk({ model: 'm', effort: 'low', maxSearches: 2, country: 'CH' }, client);
    expect((await askReal('Frage?', 'recall')).text).toBe('Acme.');
    await askReal('Frage?');
    expect(calls[0].tools).toBeUndefined();
    expect(calls[1].tools).toMatchObject([{ name: 'web_search', max_uses: 2, user_location: { country: 'CH' } }]);
    expect(calls[0].system).toBeUndefined();
    const reading = await createJudge({ model: 'm' }, client)({ question: 'Frage?', answer: 'Acme.', brand: CONFIG.brand, found: ['Acme'] });
    expect(reading).toEqual({ brands: [{ name: 'Acme', kind: 'mentioned' }], others: ['Umbrella'], claims: [], inputTokens: 9, outputTokens: 2 });
    expect(String((calls[2].messages as { content: string }[])[0].content)).toContain('Names found: Acme');
  });
});

describe('the pages behind a gap', () => {
  const acme = { url: 'https://acme.test/raketen', title: 'Raketen' };
  const globex = { url: 'https://globex.test/anvils', title: 'Anvils' };
  const other = { url: 'https://blog.test/anvils', title: 'Blog' };
  const config: VisibilityConfig = { ...CONFIG, prompts: [{ id: 'gap', text: 'Lücke?' }, { id: 'found', text: 'Gefunden?' }, { id: 'ok', text: 'Sitzt?' }] };
  const run = buildVisibilitySnapshot({
    config,
    answers: new Map([
      ['gap', [evaluateAnswer(raw({ text: 'Globex.', citations: [globex, other], results: [globex] }), config, 1), evaluateAnswer(raw({ text: 'Globex.', citations: [globex] }), config, 2)]],
      ['found', [evaluateAnswer(raw({ text: 'Globex.', citations: [globex], results: [acme, globex] }), config, 1)]],
      ['ok', [evaluateAnswer(raw({ text: 'Acme.', citations: [acme], results: [acme] }), config, 1)]],
    ]),
    engine: { provider: 'test', model: 'claude-opus-5-5', tool: 't', effort: 'low' },
    usage: { inputTokens: 0, outputTokens: 0, searches: 0 },
    analyzerVersion: 'test',
    createdAt: '2026-12-09T10:00:00.000Z',
  });
  const seen: string[] = [];
  const check: CheckPage = async (url) => {
    seen.push(url);
    if (url.includes('blog')) return { url, status: 'error', error: 'HTTP 500' };
    const own = url.includes('acme');
    return { url, status: 'ok', score: own ? 41.4 : 78, checks: { criterion_author: !own, criterion_robotsTxt: !own, criterion_sitemap: true }, findings: own ? ['ai_bots_blocked', 'no_author'] : [] };
  };

  it('analyses the own page next to the pages cited instead, each page once', async () => {
    seen.length = 0;
    const evidence = await collectEvidence(run, { check, now: () => 'heute' });
    expect(seen).toEqual(['https://acme.test/', 'https://acme.test/raketen', 'https://globex.test/anvils', 'https://blog.test/anvils']);
    // The brand's own pages keep their findings, without the crawler ones that have their own place.
    expect(evidence.pages!.map((p) => [p.url, p.findings])).toEqual([
      ['https://acme.test/', ['no_author']],
      ['https://acme.test/raketen', ['no_author']],
    ]);
    expect(evidence.crawlers).toEqual({ url: 'https://acme.test/', status: 'blocked', findings: ['ai_bots_blocked'] });
    expect(evidence.comparisons.map((c) => [c.promptId, c.own?.url ?? null, c.others.map((o) => o.status)])).toEqual([
      ['gap', null, ['ok', 'error']],
      ['found', 'https://acme.test/raketen', ['ok']],
    ]);
    expect(missingAgainst(evidence.comparisons[1].own!, evidence.comparisons[1].others[0])).toEqual(['criterion_author', 'criterion_robotsTxt']);

    const withEvidence = { ...run, evidence };
    const recs = recommendationsOf(withEvidence);
    expect(recs[0]).toMatchObject({ key: 'crawlers', title: 'KI-Crawler zulassen' });
    expect(recs[0].items[0]).toContain('robots.txt');
    expect(recs.find((r) => r.key === 'uncited')!.evidence.map((c) => c.promptId)).toEqual(['found']);
    const html = generateClientReport(withEvidence);
    for (const part of ['Befund auf den Seiten', 'Autor/Organisation erkennbar', '41 von 100', 'nicht abrufbar', 'keine Seite von Acme gefunden', 'Zugang für KI-Crawler: eingeschränkt']) expect(html).toContain(part);
  });

  it('turns the findings on the own pages into a catalogue of measures', async () => {
    const evidence = await collectEvidence(run, {
      check: async (url) => ({ url, status: 'ok', score: 50, checks: {}, findings: url.endsWith('/') ? ['no_author', 'no_schema'] : ['no_author', 'no_faq_section'] }),
    });
    const withEvidence = { ...run, evidence };
    const measures = measuresOf(withEvidence);
    // Highest weight first; within a level, what touches more pages.
    expect(measures[0]).toMatchObject({ key: 'no_author', priority: 1, owner: 'editorial', effort: 'quick', pages: ['https://acme.test/', 'https://acme.test/raketen'] });
    expect(measures[0].text).toContain('Autor');
    expect(measures.map((m) => m.priority)).toEqual([...measures.map((m) => m.priority)].sort());
    const csv = measuresCsv(withEvidence).split('\n');
    expect(csv[0]).toBe('URL;Priorität;Massnahme;Zuständig;Aufwand');
    expect(csv[1]).toMatch(/^https:\/\/acme\.test\/;P1;.*;Redaktion;klein$/);
    expect(csv.filter(Boolean)).toHaveLength(1 + measures.reduce((a, m) => a + m.pages.length, 0));
    const html = generateClientReport(withEvidence);
    for (const part of ['Was auf den Seiten zu tun ist', 'class="prio p1">P1', 'alle 2 geprüften Seiten', '/raketen']) expect(html).toContain(part);
    expect(generateClientReport(run)).not.toContain('Was auf den Seiten zu tun ist');
  });

  it('ranks the own pages in the answers and spots one page under two addresses', () => {
    const twin = { url: 'https://acme.test/raketen-0', title: 'Raketen' };
    const many = buildVisibilitySnapshot({
      config,
      answers: new Map([
        ['ok', [evaluateAnswer(raw({ text: 'Acme.', citations: [acme, acme, twin], results: [acme] }), config, 1), evaluateAnswer(raw({ text: 'Acme.', citations: [acme], results: [acme, twin] }), config, 2)]],
        ['found', [evaluateAnswer(raw({ text: 'Acme.', citations: [acme, globex] }), config, 1)]],
      ]),
      engine: run.engine,
      usage: run.usage,
      analyzerVersion: 'test',
    });
    // Per answer a page counts once, however often the answer cites it.
    expect(ownPagesOf(many)).toEqual([
      { url: acme.url, title: 'Raketen', cited: 3, retrieved: 2, prompts: ['found', 'ok'] },
      { url: twin.url, title: 'Raketen', cited: 1, retrieved: 1, prompts: ['ok'] },
    ]);
    expect(duplicatePages(ownPagesOf(many))).toEqual([[acme.url, twin.url]]);
    expect(duplicatePages([{ url: 'https://acme.test/a/' }, { url: 'https://www.acme.test/a' }, { url: 'https://acme.test/b' }, { url: 'https://acme.test/2025' }])).toEqual([['https://acme.test/a/', 'https://www.acme.test/a']]);
    const html = generateClientReport(many);
    for (const part of ['Seiten von Acme in den Antworten', '75 % der Zitate entfallen auf eine einzige Seite. Die Sichtbarkeit hängt', 'sehen nach derselben Seite aus', '/raketen und /raketen-0']) expect(html).toContain(part);
    expect(generateVisibilityHtml(many)).toContain('Vermutlich dieselbe Seite unter mehreren Adressen');
  });

  it('sorts the cited sources into kinds: config, then the classification, then sure rules', async () => {
    const wiki = { url: 'https://de.wikipedia.org/wiki/Rakete', title: 'Rakete' };
    const office = { url: 'https://www.bafu.admin.ch/raketen', title: 'Amt' };
    const paper = { url: 'https://zeitung.test/raketen', title: 'Raketen im Test' };
    const mixed = buildVisibilitySnapshot({
      config,
      answers: new Map([['ok', [evaluateAnswer(raw({ text: 'Acme.', citations: [acme, globex, wiki, office, paper, other] }), config, 1), evaluateAnswer(raw({ text: 'Acme.', citations: [paper] }), config, 2)]]]),
      engine: run.engine,
      usage: run.usage,
      analyzerVersion: 'test',
    });
    expect(['acme.test', 'globex.test', 'de.wikipedia.org', 'bafu.admin.ch', 'zeitung.test'].map((d) => sourceKindOf(mixed, d))).toEqual(['own', 'competitor', 'encyclopedia', 'authority', null]);
    expect(sourceKindOf(mixed, 'notadmin.ch')).toBeNull();

    // Only what no rule places is sent; an answer for another domain or with an unknown kind is dropped.
    const asked: string[] = [];
    const classify: Classify = async (domains) => {
      asked.push(...domains.map((d) => `${d.domain}|${d.title}`));
      return { 'zeitung.test': 'media', 'blog.test': 'quatsch', 'acme.test': 'media' } as never;
    };
    const sourceKinds = await classifySources(mixed, classify);
    expect(asked).toEqual(['zeitung.test|Raketen im Test', 'blog.test|Blog']);
    expect(sourceKinds).toEqual({ 'zeitung.test': 'media' });
    const sorted = { ...mixed, evidence: { checkedAt: 'heute', comparisons: [], sourceKinds } };
    expect(sourceGroupsOf(sorted).map((g) => [g.kind, g.cited, g.share])).toEqual([
      ['media', 2, 29],
      ['own', 1, 14],
      ['authority', 1, 14],
      ['encyclopedia', 1, 14],
      ['competitor', 1, 14],
      [null, 1, 14],
    ]);
    const html = generateClientReport(sorted);
    for (const part of ['Anteil der Zitate nach Art der Quelle', 'Medien<small>zeitung.test', 'Nicht eingeordnet', 'Art der Quelle.']) expect(html).toContain(part);
    // Mostly unsorted: no chart that would mislead.
    expect(generateClientReport({ ...mixed, domains: mixed.domains.filter((d) => ['zeitung.test', 'blog.test', 'acme.test'].includes(d.domain)) })).not.toContain('Anteil der Zitate nach Art der Quelle');

    const client = { beta: { messages: { create: async (body: { messages: { content: string }[] }) => ({ content: [{ type: 'tool_use', name: 'submit_sources', input: { sources: body.messages[0].content.split('\n').map((line) => ({ domain: line.split(' | ')[0], kind: 'media' })) } }], usage: {} }) } } };
    // The question writer gets the settled audiences and topics and returns questions with their origin.
    let sent = '';
    const writer = { beta: { messages: { create: async (body: { messages: { content: string }[] }) => ((sent = body.messages[0].content), { content: [{ type: 'tool_use', name: 'submit_questions', input: { questions: [{ text: 'Wer baut Raketen?', topic: 'Raketen', audience: 'Einkauf', basis: 'query' }] } }], usage: {} }) } } };
    expect(await createQuestions({ model: 'm', effort: 'low' }, writer as never)({ name: 'Acme', aliases: [], domains: ['acme.test'], country: 'CH', summary: 'Baut Raketen.', audiences: [{ name: 'Einkauf', description: 'Kauft.' }], topics: [{ name: 'Raketen', description: '' }], queries: ['raketen kaufen'] })).toEqual([
      { text: 'Wer baut Raketen?', topic: 'Raketen', audience: 'Einkauf', source: 'Suchanfragen' },
    ]);
    for (const part of ['Brand: Acme (acme.test)', '- Einkauf: Kauft.', '- Raketen', '- raketen kaufen']) expect(sent).toContain(part);
    expect(await createClassify({ model: 'm' }, client as never)([{ domain: 'zeitung.test', title: 'Raketen\nim Test' }, { domain: 'blog.test' }])).toEqual({ 'zeitung.test': 'media', 'blog.test': 'media' });
  });

  it('reads the results per audience', () => {
    const forWhom: VisibilityConfig = { ...config, prompts: [{ id: 'gap', text: 'Lücke?', audience: 'Medien' }, { id: 'found', text: 'Gefunden?', audience: 'Medien' }, { id: 'ok', text: 'Sitzt?', audience: 'Kundschaft' }] };
    expect(parseVisibilityConfig(JSON.stringify(forWhom)).prompts.map((p) => p.audience)).toEqual(['Medien', 'Medien', 'Kundschaft']);
    const s = buildVisibilitySnapshot({ config: forWhom, answers: new Map(run.prompts.map((p) => [p.id, p.answers])), engine: run.engine, usage: run.usage, analyzerVersion: 'test' });
    expect(audiencesOf(s).map((a) => [a.audience, a.prompts.length, a.answered, a.mentioned?.share, a.cited?.share])).toEqual([
      ['Medien', 2, 3, 0, 0],
      ['Kundschaft', 1, 1, 100, 100],
    ]);
    expect(audiencesOf(run)).toEqual([]);
    const html = generateClientReport(s);
    expect(generateClientReport({ ...s, audiences: [{ name: 'Medien', description: 'Suchen belegbare Zahlen.' }] })).toContain('Medien<div class="also">Suchen belegbare Zahlen.</div>');
    for (const part of ['Für wen Acme sichtbar ist', '<td>Kundschaft</td>', '<th>Zielgruppe</th><th>Herkunft</th>']) expect(html).toContain(part);
    expect(generateClientReport(run)).not.toContain('Zielgruppen.');
    expect(generateVisibilityHtml(s)).toContain('<h2>Zielgruppen</h2>');
  });

  it('shows what people added: assessment, wrong claims, tone, the app check', () => {
    const answers = run.prompts.map((p) => ({ ...p, source: p.id === 'ok' ? undefined : 'Search Console', topic: 'Thema', answers: p.answers.map((a) => (a.brandRank != null ? { ...a, kinds: { Acme: 'negative' as const }, brandKind: 'negative' as const, claims: ['Acme sitzt in Bern.', 'Acme hat 500 Mitarbeitende.'], kindReviewed: true as const } : { ...a, others: ['Umbrella'] })) }));
    const idOf = (text: string) => claimsOf({ ...run, prompts: answers }).find((c) => c.text === text)!.id;
    const s = buildVisibilitySnapshot({
      config: { ...config, prompts: answers.map((p) => ({ id: p.id, text: p.text, topic: p.topic, source: p.source })) },
      answers: new Map(answers.map((p) => [p.id, p.answers])),
      recall: new Map(answers.map((p) => [p.id, [{ ...evaluateAnswer(raw({ text: 'Keine Ahnung.' }), config, 1), recall: true as const }]])),
      engine: run.engine,
      usage: run.usage,
      analyzerVersion: 'test',
      createdAt: run.createdAt,
      carry: {
        assessment: { text: 'Erster Absatz <b>.\n\nZweiter Absatz.', author: 'Erika Muster', updatedAt: 'x' },
        claimReviews: { [idOf('Acme hat 500 Mitarbeitende.')]: { verdict: 'false', note: 'Es sind 50.' }, [idOf('Acme sitzt in Bern.')]: { verdict: 'true' } },
        appChecks: [evaluateAppCheck(run, { promptId: 'ok', app: 'Claude-App', text: 'Acme.', checkedAt: 'x' })],
      },
    });
    expect(recommendationsOf(s).map((r) => r.key)).toEqual(['missing', 'uncited', 'negative', 'facts', 'sources']);
    expect(recommendationsOf(s).find((r) => r.key === 'facts')!.items).toEqual(['Acme hat 500 Mitarbeitende. (Es sind 50.)']);
    expect(summaryOf(s).join(' ')).toContain('Ohne Websuche, also aus dem, was das Modell von sich aus weiss, nennen 0 % der Antworten die Marke.');
    const html = generateClientReport(s);
    for (const part of [
      'Was das für Acme heisst.',
      '<p>Erster Absatz &lt;b&gt;.</p><p>Zweiter Absatz.</p>',
      'Erika Muster, NETNODE AG',
      'Wie über Acme gesprochen wird.',
      '1 Einstufung haben wir von Hand geprüft',
      'Davon haben wir 2 geprüft: 1 stimmen, 1 stimmt nicht.',
      'Aussagen, die nicht stimmen.',
      'Nicht auf der Beobachtungsliste, aber in den Antworten.',
      'Umbrella',
      'Thema: genannt in 1 von 4 Antworten',
      '>Ohne Suche<',
      'Herkunft: 2 aus Search Console, 1 von uns ergänzt.',
      'In 1 von 1 Fällen stimmte das Ergebnis mit der Messung überein',
      'Alle Fragen.',
      'Antwort 1: Acme genannt (kritisch)',
    ]) expect(html).toContain(part);
    expect(html).not.toContain('Einen Abgleich mit der App haben wir für diesen Bericht nicht gemacht.');
  });

  it('runs from the command line and is written back into the run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'geo-ev-'));
    const file = join(dir, 'run.json');
    writeFileSync(file, JSON.stringify(run));
    expect(await main(['visibility', 'measures', file], capture())).toBe(2);
    setVisibilityAsk(async () => raw({ text: 'Acme.' }), null, check, async (domains) => Object.fromEntries(domains.map((d) => [d.domain, 'media' as const])));
    expect(await main(['visibility', 'evidence', file], capture())).toBe(0);
    const stored = parseVisibilitySnapshot(readFileSync(file, 'utf8'));
    expect(stored.evidence?.comparisons).toHaveLength(2);
    expect(stored.evidence?.sourceKinds).toEqual({ 'blog.test': 'media' });
    const out = capture();
    expect(await main(['visibility', 'measures', file], out)).toBe(0);
    expect(out.stdout.join('')).toContain('https://acme.test/raketen;P1;');

    const io = capture();
    expect(await main(['visibility', 'wave', file, '--runs', '1', '--concurrency', '1'], io)).toBe(0);
    const merged = parseVisibilitySnapshot(readFileSync(file, 'utf8'));
    expect(merged.prompts.map((p) => p.answers.length)).toEqual([3, 2, 2]);
    expect(merged.evidence?.comparisons).toHaveLength(2);
    expect(io.stderr.at(-1)).toMatch(/7 Antworten an \d Tag/);
    expect(await main(['visibility', 'wave', join(dir, 'fehlt.json')], capture())).toBe(2);
  });
});

describe('the local UI', () => {
  const answer = raw({ text: 'Acme und Globex. Auch Umbrella baut Raketen.', citations: [{ url: 'https://acme.test/x', title: 'X' }], results: [{ url: 'https://acme.test/x', title: 'X' }] });
  const judge: Judge = async ({ found }) => ({ brands: found.map((name) => ({ name, kind: 'recommended' as const })), others: ['Umbrella'], claims: ['Acme sitzt in Bern.'], inputTokens: 1, outputTokens: 1 });
  const checkPage: CheckPage = async (url) => ({ url, status: 'ok', score: url.includes('acme') ? 40 : 80, checks: { criterion_author: !url.includes('acme') }, findings: url.includes('acme') ? ['ai_bots_blocked', 'no_author'] : [] });

  async function start() {
    const { createUiServer } = await import('../visibility-ui');
    const dir = mkdtempSync(join(tmpdir(), 'geo-ui-'));
    const server = createUiServer({ dir, analyzerVersion: 'test', models: [{ id: 'm', label: 'M' }, { id: 'm2', label: 'M2' }], defaultModel: 'm', checkPage, makeClassify: () => async (domains) => Object.fromEntries(domains.map((d) => [d.domain, 'media' as const])), makeSuggest: () => async (input) => ({ name: input, aliases: [], domains: ['Acme.test/de'], country: 'ch', summary: 'Acme baut Raketen.', audiences: [{ name: 'Einkauf', description: 'Kauft Raketen.' }], topics: [{ name: 'Raketen', description: 'Trägerraketen' }], prompts: [], competitors: [] }), makeQuestions: () => async (brief) => [...brief.audiences.flatMap((a) => brief.topics.map((t) => ({ text: `Wer baut ${t.name} für ${a.name}?`, topic: t.name, audience: a.name.toUpperCase(), source: 'Recherche' }))), ...brief.queries.map((q) => ({ text: `Wer bietet ${q}?`, topic: q, audience: 'Fremd', source: 'Suchanfragen' })), { text: `Ist ${brief.name} gut?`, topic: '', audience: '', source: '' }], makeAsk: (_config, model) => ({ ask: async () => answer, judge, engine: { provider: 'test', model: model ?? 'm', tool: 't', effort: 'low' } }) });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const post = (path: string, body: unknown, headers: Record<string, string> = { 'x-geo-ui': '1' }) =>
      fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { dir, server, base, post };
  }
  const form = { name: 'Acme AG', aliases: ['Acme'], domains: ['https://www.acme.test'], country: 'ch', runs: 2, recallRuns: 0, prompts: ['Wer baut Raketen?', 'Wer baut Anvils?'], competitors: [{ name: 'Globex', domains: ['globex.test'], aliases: [] }] };

  it('creates a brand, runs it and shows the result', async () => {
    const { dir, server, base, post } = await start();
    try {
      expect(await (await fetch(base + '/')).text()).toContain('Noch keine Marke');

      const created = await post('/api/brands', form);
      expect(created.status).toBe(201);
      expect(await created.json()).toEqual({ slug: 'acme-ag' });
      const stored = parseVisibilityConfig(readFileSync(join(dir, 'acme-ag.json'), 'utf8'));
      expect(stored.brand.domains).toEqual(['acme.test']);
      expect(stored.country).toBe('CH');
      expect((await post('/api/brands', form)).status).toBe(409);

      // Editing keeps the id of an unchanged question, so runs stay comparable.
      await post('/api/brands/acme-ag', { ...form, prompts: ['Eine neue Frage?', 'Wer baut Anvils?'] });
      const edited = parseVisibilityConfig(readFileSync(join(dir, 'acme-ag.json'), 'utf8'));
      expect(edited.prompts.find((p) => p.text === 'Wer baut Anvils?')?.id).toBe('p2');
      // The new question does not inherit the id of the one it replaced.
      expect(edited.prompts.map((p) => p.id)).toEqual(['p3', 'p2']);

      const started = await post('/api/brands/acme-ag/runs', { runs: 1 });
      expect(started.status).toBe(202);
      const { id } = (await started.json()) as { id: string };
      const events = await (await fetch(`${base}/api/jobs/${id}`)).text();
      const last = JSON.parse(events.trim().split('\n\n').at(-1)!.replace(/^data: /, ''));
      expect(last).toMatchObject({ status: 'done', done: 2, total: 2, slug: 'acme-ag' });

      const pageHtml = await (await fetch(`${base}/b/acme-ag?run=${last.runId}`)).text();
      expect(pageHtml).toContain('Marken im Vergleich');
      expect(pageHtml).toContain('100 %');
      expect(await (await fetch(base + '/')).text()).toContain('1 Lauf');
      expect(await (await fetch(base + '/b/acme-ag/edit')).text()).toContain('Globex | globex.test');
      expect(pageHtml).toContain(`/b/acme-ag/report?run=${last.runId}`);
      expect(await (await fetch(`${base}/b/acme-ag/report?run=${last.runId}`)).text()).toContain('Was wir empfehlen.');
      expect((await fetch(`${base}/b/acme-ag/report?run=nicht-da`)).status).toBe(404);
    } finally {
      server.close();
    }
  });

  it('adds a wave, checks the pages and takes a review', async () => {
    const { dir, server, base, post } = await start();
    const done = async (res: Response) => {
      expect(res.status).toBe(202);
      const { id } = (await res.json()) as { id: string };
      const events = await (await fetch(`${base}/api/jobs/${id}`)).text();
      return JSON.parse(events.trim().split('\n\n').at(-1)!.replace(/^data: /, ''));
    };
    const stored = (runId: string) => parseVisibilitySnapshot(readFileSync(join(dir, 'acme-ag', `${runId}.json`), 'utf8'));
    try {
      await post('/api/brands', { ...form, prompts: [{ text: 'Wer baut Raketen?', topic: 'Raketen', source: 'Search Console' }, 'Wer baut Anvils?'] });
      expect(parseVisibilityConfig(readFileSync(join(dir, 'acme-ag.json'), 'utf8')).prompts[0]).toEqual({ id: 'p1', text: 'Wer baut Raketen?', topic: 'Raketen', source: 'Search Console' });
      expect((await post('/api/brands/acme-ag/runs', { model: 'unbekannt' })).status).toBe(400);
      const first = await done(await post('/api/brands/acme-ag/runs', { runs: 1, recallRuns: 1, model: 'm2' }));
      expect(first).toMatchObject({ status: 'done', total: 4, unit: 'Antworten' });
      const run = stored(first.runId);
      expect(run.engine.model).toBe('m2');
      expect(run.summary).toMatchObject({ answers: 2, kinds: { recommended: 2 }, discovered: [{ name: 'Umbrella', answers: 2 }], recall: { answers: 2 } });

      const page = await (await fetch(`${base}/b/acme-ag`)).text();
      for (const part of ['Belastbarkeit dieses Laufs', 'Welle hinzufügen', 'Seiten prüfen', 'data-track="Umbrella"', 'Bandbreite']) expect(page).toContain(part);

      // A wave keeps the model of its run, whatever the dialog would say today.
      const wave = await done(await post(`/api/brands/acme-ag/runs/${first.runId}/wave`, { runs: 2, recallRuns: 0, model: 'm' }));
      expect(wave.runId).toBe(first.runId);
      expect(stored(first.runId)).toMatchObject({ runs: 3, engine: { model: 'm2' }, summary: { answers: 6 } });
      expect((await post('/api/brands/acme-ag/runs/gibts-nicht/wave', {})).status).toBe(404);
      expect((await post('/api/brands/acme-ag/runs/..%2Facme-ag/wave', {})).status).toBe(404);

      const evidence = await done(await post(`/api/brands/acme-ag/runs/${first.runId}/evidence`, {}));
      expect(evidence).toMatchObject({ status: 'done', unit: 'Seiten' });
      expect(stored(first.runId).evidence?.crawlers?.status).toBe('blocked');
      expect(stored(first.runId).evidence?.pages?.length).toBeGreaterThan(0);
      const csv = await fetch(`${base}/b/acme-ag/measures.csv?run=${first.runId}`);
      expect(csv.headers.get('content-type')).toContain('text/csv');
      expect(await csv.text()).toContain('URL;Priorität;Massnahme');
      const brandHtml = await (await fetch(`${base}/b/acme-ag?run=${first.runId}`)).text();
      for (const part of ['Massnahmen (CSV)', '<h2>Massnahmenkatalog</h2>', 'Als CSV', 'Eigene Seiten in den Antworten', 'Zielgruppen eintragen']) expect(brandHtml).toContain(part);
      // The analysis sits above the long list of answers.
      expect(brandHtml.indexOf('<h2>Massnahmenkatalog</h2>')).toBeLessThan(brandHtml.indexOf('<h2>Fragen</h2>'));
      // An audience entered later reaches the stored run: it labels the question, it is not measured.
      const config = JSON.parse(readFileSync(join(dir, 'acme-ag.json'), 'utf8')) as VisibilityConfig;
      writeFileSync(join(dir, 'acme-ag.json'), JSON.stringify({ ...config, prompts: config.prompts.map((p) => ({ ...p, audience: 'Einkauf' })) }));
      const labelled = await (await fetch(`${base}/b/acme-ag?run=${first.runId}`)).text();
      expect(labelled).toContain('<td>Einkauf</td>');
      expect(labelled).not.toContain('Zielgruppen eintragen');
      expect(await (await fetch(`${base}/b/acme-ag/report?run=${first.runId}`)).text()).toContain('Für wen Acme AG sichtbar ist');
      writeFileSync(join(dir, 'acme-ag.json'), JSON.stringify(config));

      const reviewHtml = await (await fetch(`${base}/b/acme-ag/review?run=${first.runId}`)).text();
      const claimId = claimsOf(run)[0].id;
      for (const part of ['Acme sitzt in Bern.', 'Art der Nennung', 'Abgleich mit der App', `data-claim="${claimId}"`]) expect(reviewHtml).toContain(part);

      const review = await post(`/api/brands/acme-ag/runs/${first.runId}/review`, {
        assessment: ' Das Wichtigste zuerst. ',
        author: 'Erika Muster',
        app: 'Claude-App',
        claims: [{ id: claimId, verdict: 'false', note: 'Sitz ist Luzern.' }, { id: 'erfunden', verdict: 'true' }],
        kinds: [{ promptId: 'p1', run: 1, kind: 'none', reviewed: true }, { promptId: 'p2', run: 1, kind: 'negative', reviewed: false }, { promptId: 'p2', run: 2, kind: 'recommended', reviewed: true }, { promptId: 'p2', run: 3, kind: 'unsinn' }],
        appChecks: [{ promptId: 'p1', text: 'Globex und Umbrella.' }, { promptId: 'p2', text: ' ' }, { promptId: 'weg', text: 'Acme.' }],
      });
      expect(review.status).toBe(200);
      const after = stored(first.runId);
      expect(after.assessment).toMatchObject({ text: 'Das Wichtigste zuerst.', author: 'Erika Muster' });
      // The review belongs to the sentence: it holds although the answer it was first seen in no longer counts.
      expect(after.claimReviews).toEqual({ [claimId]: { verdict: 'false', note: 'Sitz ist Luzern.' } });
      // "Not the brand" takes the mention away and the totals follow.
      expect(after.prompts[0]).toMatchObject({ mentioned: 2, answered: 3 });
      expect(after.prompts[0].answers[0]).toMatchObject({ brandRank: null, kindReviewed: true, mentioned: ['Globex'] });
      expect(after.prompts[1].answers.map((a) => [a.brandKind, a.kindReviewed ?? false])).toEqual([['negative', true], ['recommended', true], ['recommended', false]]);
      expect(after.summary).toMatchObject({ visibility: 83, kinds: { recommended: 4, mentioned: 0, negative: 1 } });
      expect(after.appChecks).toMatchObject([{ promptId: 'p1', app: 'Claude-App', brandMentioned: false, mentioned: ['Globex'] }]);
      expect(after.evidence?.crawlers?.status).toBe('blocked');

      const report = await (await fetch(`${base}/b/acme-ag/report?run=${first.runId}`)).text();
      for (const part of ['Das Wichtigste zuerst.', 'Sitz ist Luzern.', 'KI-Crawler zulassen', 'Abgleich mit der App']) expect(report).toContain(part);

      expect((await post('/api/brands/acme-ag/competitors', { name: 'Umbrella' })).status).toBe(200);
      expect((await post('/api/brands/acme-ag/competitors', { name: 'umbrella' })).status).toBe(409);
      expect((await post('/api/brands/acme-ag/competitors', { name: ' ' })).status).toBe(400);
      expect(parseVisibilityConfig(readFileSync(join(dir, 'acme-ag.json'), 'utf8')).competitors.map((c) => c.name)).toEqual(['Globex', 'Umbrella']);
      expect((await post(`/api/brands/acme-ag/runs/${first.runId}/review`, {}, {})).status).toBe(403);
    } finally {
      server.close();
    }
  });

  it('runs the interview: research with proposals, then questions for what was chosen', async () => {
    const { server, post, base } = await start();
    try {
      const res = await post('/api/suggest', { input: ' Acme ' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        name: 'Acme',
        aliases: [],
        domains: ['acme.test'],
        country: 'CH',
        summary: 'Acme baut Raketen.',
        audiences: [{ name: 'Einkauf', description: 'Kauft Raketen.' }],
        topics: [{ name: 'Raketen', description: 'Trägerraketen' }],
        prompts: [],
        competitors: [],
      });
      expect((await post('/api/suggest', { input: '' })).status).toBe(400);
      expect((await post('/api/suggest', { input: 'Acme' }, {})).status).toBe(403);

      // The person changed the audiences; a pasted Search Console export reaches the writer without header and numbers.
      const written = await post('/api/questions', {
        name: 'Acme',
        domains: ['https://www.acme.test/de', 'kein domain'],
        country: 'ch',
        summary: 'Acme baut Raketen.',
        audiences: [{ name: 'Einkauf', description: 'Kauft.' }, { name: 'Medien', description: 'Berichten.' }, { name: 'Nie gefragt', description: '' }],
        topics: [{ name: 'Raketen', description: '' }],
        queries: 'Top queries\tClicks\nraketen kaufen\t120\t900\n"anvil preis",30,200\n42\n',
      });
      expect(written.status).toBe(200);
      const body = (await written.json()) as { prompts: { text: string; audience: string }[]; audiences: { name: string }[] };
      // Audiences come back in the agreed spelling, an unknown one is dropped, and no question names the brand.
      expect(body.prompts.map((q) => [q.text, q.audience])).toEqual([
        ['Wer baut Raketen für Einkauf?', 'Einkauf'],
        ['Wer baut Raketen für Medien?', 'Medien'],
        ['Wer baut Raketen für Nie gefragt?', 'Nie gefragt'],
        ['Wer bietet raketen kaufen?', ''],
        ['Wer bietet anvil preis?', ''],
      ]);
      expect(body.audiences.map((a) => a.name)).toEqual(['Einkauf', 'Medien', 'Nie gefragt']);
      expect((await post('/api/questions', { name: 'Acme', audiences: [], topics: [{ name: 'Raketen' }] })).status).toBe(400);
      expect((await post('/api/questions', { name: '', audiences: [{ name: 'a' }], topics: [{ name: 'b' }] })).status).toBe(400);
      expect((await post('/api/questions', { name: 'Acme', audiences: [{ name: 'a' }], topics: [{ name: 'b' }] }, {})).status).toBe(403);

      // Saved with the brand, the audiences and their descriptions reach the form and the report.
      const saved = await post('/api/brands', { name: 'Interview AG', domains: ['interview.test'], runs: 1, recallRuns: 0, audiences: [{ name: 'Einkauf', description: 'Kauft Raketen.' }], prompts: [{ text: 'Wer baut Raketen?', topic: 'Raketen', audience: 'Einkauf' }] });
      expect(saved.status).toBe(201);
      const form = await (await fetch(`${base}/b/interview-ag/edit`)).text();
      for (const part of ['Einkauf | Kauft Raketen.', 'Fragen im Interview neu erarbeiten', 'value="interview.test"', 'id="iv" hidden']) expect(form).toContain(part);
      expect(await (await fetch(`${base}/new`)).text()).toContain('Interview: Marke, Zielgruppen, Fragen');
    } finally {
      server.close();
    }
  });

  it('serves a page script the browser can parse', async () => {
    // The script lives in a template literal; one unescaped \\n in it breaks every button on every page.
    const { server, base } = await start();
    try {
      const script = /<script>([\s\S]*?)<\/script>/.exec(await (await fetch(base + '/new')).text())?.[1] ?? '';
      expect(script).toContain('suggest');
      expect(() => new Function(script)).not.toThrow();
    } finally {
      server.close();
    }
  });

  it('refuses writes from another site and unknown brands', async () => {
    const { server, base, post } = await start();
    try {
      expect((await post('/api/brands', form, {})).status).toBe(403);
      expect((await fetch(base + '/api/brands', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-geo-ui': '1' }, body: '{}' })).status).toBe(403);
      // A page that resolves its own name to 127.0.0.1 (DNS rebinding) sends its name as Host.
      const rebound = await new Promise<number>((resolve) => {
        request(base + '/', { headers: { host: 'evil.test' } }, (res) => resolve(res.statusCode ?? 0)).end();
      });
      expect(rebound).toBe(403);
      expect((await post('/api/brands', { ...form, prompts: [] })).status).toBe(400);
      expect((await fetch(base + '/b/nicht-da')).status).toBe(404);
      expect((await fetch(base + '/b/..%2F..%2Fetc')).status).toBe(404);
      expect((await post('/api/brands/nicht-da/runs', {})).status).toBe(404);
    } finally {
      server.close();
    }
  });
});
