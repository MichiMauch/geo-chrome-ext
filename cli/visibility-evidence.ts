// Why a question is a gap: the page analysis on the pages behind the answers.
//
// A run says where the brand is missing. This looks at the pages: is the
// brand's site open to AI crawlers at all, and for every question with a gap,
// which criteria does a page cited instead meet that the brand's page does
// not. It turns "build content" into something that can be checked on the
// page.
import { translations } from '../src/utils/i18n';
import { getRecommendationPriority, recommendationMeta } from '../src/utils/recommendations';
import { analyzeUrl } from './analyze';
import { pageEntryOf } from './snapshot';
import { hostOf, ownPagesOf, ownsHost, sourceKindOf, SOURCE_KINDS, type Classify, type Evidence, type PageCheck, type PromptResult, type SourceKind, type SourceRef, type VisibilitySnapshot } from './visibility';

/** Analyses one page; resolves with an error entry instead of throwing. */
export type CheckPage = (url: string) => Promise<PageCheck & { findings?: string[] }>;

export const checkPage: CheckPage = async (url) => {
  try {
    const entry = pageEntryOf(await analyzeUrl(url));
    return { url: entry.url, status: 'ok', score: entry.totalScore, checks: entry.checks, findings: (entry.findings ?? []).map((f) => f.key) };
  } catch (err) {
    return { url, status: 'error', error: err instanceof Error ? err.message : String(err) };
  }
};

const CRAWLER_FINDINGS = ['ai_bots_blocked', 'ai_bots_firewall'];

function mostUsed(refs: SourceRef[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const ref of refs) counts.set(ref.url, (counts.get(ref.url) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([url]) => url);
}

/** Questions where the brand is not named in every answer, weakest first. */
export function gapPrompts(s: VisibilitySnapshot): PromptResult[] {
  return s.prompts.filter((p) => p.answered > 0 && p.mentioned < p.answered).sort((a, b) => a.mentioned / a.answered - b.mentioned / b.answered);
}

/**
 * Analyses the brand's site for crawler access and, for up to `maxPrompts`
 * questions with a gap, the brand's page the search found next to the pages
 * cited instead. Pages are analysed once, however many questions share them.
 */
export async function collectEvidence(
  s: VisibilitySnapshot,
  options: { check?: CheckPage; classify?: Classify; maxPrompts?: number; perPrompt?: number; maxOwn?: number; now?: () => string; onPage?: (url: string, done: number, total: number) => void } = {}
): Promise<Evidence> {
  const check = options.check ?? checkPage;
  const own = (ref: SourceRef) => ownsHost(s.brand, hostOf(ref.url));
  const plan = gapPrompts(s)
    .slice(0, options.maxPrompts ?? 4)
    .map((p) => ({
      promptId: p.id,
      own: mostUsed(p.answers.flatMap((a) => (a.retrieved ?? []).filter(own)), 1)[0] ?? null,
      others: mostUsed(p.answers.flatMap((a) => (a.cited ?? []).filter((c) => !own(c))), options.perPrompt ?? 2),
    }));
  const home = s.brand.domains?.[0] ? `https://${s.brand.domains[0]}/` : null;
  // The brand's pages the answers use most: what the catalogue of measures is about.
  const ownUrls = ownPagesOf(s)
    .slice(0, options.maxOwn ?? 10)
    .map((p) => p.url);
  const urls = [...new Set([...(home ? [home] : []), ...ownUrls, ...plan.flatMap((c) => [...(c.own ? [c.own] : []), ...c.others])])];
  const results = new Map<string, Awaited<ReturnType<CheckPage>>>();
  let done = 0;
  // One after the other: the analysis replaces the global fetch and caches per origin.
  for (const url of urls) {
    results.set(url, await check(url));
    options.onPage?.(url, ++done, urls.length);
  }
  const strip = (url: string): PageCheck => {
    const { findings: _findings, ...page } = results.get(url)!;
    return page;
  };

  let crawlers: Evidence['crawlers'];
  if (home) {
    const page = results.get(home)!;
    const findings = (page.findings ?? []).filter((key) => CRAWLER_FINDINGS.includes(key));
    crawlers = { url: home, status: page.status !== 'ok' ? 'unknown' : findings.length ? 'blocked' : 'open', findings };
  }
  const pages = [...new Set([...(home ? [home] : []), ...ownUrls])].map((url) => {
    const { findings, ...page } = results.get(url)!;
    return { ...page, ...(findings ? { findings: findings.filter((key) => !CRAWLER_FINDINGS.includes(key)) } : {}) };
  });
  const sourceKinds = options.classify ? await classifySources(s, options.classify) : s.evidence?.sourceKinds;
  return {
    checkedAt: (options.now ?? (() => new Date().toISOString()))(),
    ...(crawlers ? { crawlers } : {}),
    comparisons: plan.map((c) => ({ promptId: c.promptId, own: c.own ? strip(c.own) : null, others: c.others.map(strip) })),
    ...(pages.length ? { pages } : {}),
    ...(sourceKinds && Object.keys(sourceKinds).length ? { sourceKinds } : {}),
  };
}

/**
 * Has the cited third-party domains sorted into kinds (authority, science,
 * media …). Domains the config or a sure rule already place are not sent;
 * an answer for a domain that was not asked, or with an unknown kind, is dropped.
 */
export async function classifySources(s: VisibilitySnapshot, classify: Classify, limit = 80): Promise<Record<string, SourceKind>> {
  const bare = { ...s, evidence: undefined };
  const open = s.domains.filter((d) => d.cited > 0 && sourceKindOf(bare, d.domain) === null).slice(0, limit);
  if (open.length === 0) return {};
  const title = (domain: string) => s.pages.find((p) => hostOf(p.url) === domain)?.title;
  const answer = await classify(open.map((d) => ({ domain: d.domain, ...(title(d.domain) ? { title: title(d.domain) } : {}) })));
  const asked = new Set(open.map((d) => d.domain));
  return Object.fromEntries(Object.entries(answer).filter<[string, SourceKind]>((entry): entry is [string, SourceKind] => asked.has(entry[0]) && (SOURCE_KINDS as readonly string[]).includes(entry[1])));
}

export interface Measure {
  key: string;
  /** What to do, in German. */
  text: string;
  priority: 1 | 2 | 3;
  owner: 'editorial' | 'dev';
  effort: 'quick' | 'medium' | 'project';
  /** The brand's pages the measure applies to, most cited first. */
  pages: string[];
}

/**
 * The catalogue of measures: every recommendation the page analysis fires on
 * the brand's pages, with the pages it applies to. P1 to P3 follow the
 * weight the analysis gives a recommendation; within a level, what touches
 * more pages comes first.
 */
export function measuresOf(s: VisibilitySnapshot): Measure[] {
  const measures = new Map<string, Measure>();
  for (const page of s.evidence?.pages ?? []) {
    for (const key of page.findings ?? []) {
      const weight = getRecommendationPriority(key);
      const meta = recommendationMeta(key);
      const measure = measures.get(key) ?? { key, text: findingText(key), priority: weight >= 9 ? 1 : weight >= 6 ? 2 : 3, owner: meta?.owner ?? 'dev', effort: meta?.effort ?? 'medium', pages: [] };
      measure.pages.push(page.url);
      measures.set(key, measure);
    }
  }
  return [...measures.values()].sort((a, b) => a.priority - b.priority || b.pages.length - a.pages.length || a.key.localeCompare(b.key));
}

const csvCell = (value: string) => (/[",;\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** The catalogue as CSV, one row per page and measure, for a spreadsheet. */
export function measuresCsv(s: VisibilitySnapshot): string {
  const rows = measuresOf(s).flatMap((m) => m.pages.map((url) => [url, `P${m.priority}`, m.text, OWNER[m.owner], EFFORT[m.effort]]));
  return [['URL', 'Priorität', 'Massnahme', 'Zuständig', 'Aufwand'], ...rows].map((row) => row.map(csvCell).join(';')).join('\n') + '\n';
}

export const OWNER = { editorial: 'Redaktion', dev: 'Technik' } as const;
export const EFFORT = { quick: 'klein', medium: 'mittel', project: 'gross' } as const;

/** German name of a criterion or text of a finding; the customer report is German. */
export const criterionLabel = (id: string): string => translations.de[id] ?? id;
export const findingText = (key: string): string => translations.de[`rec_${key}`] ?? key;

/** Criteria the other page meets and the own page does not. */
export function missingAgainst(own: PageCheck, other: PageCheck): string[] {
  return Object.entries(other.checks ?? {})
    .filter(([id, met]) => met && own.checks?.[id] === false)
    .map(([id]) => id);
}
