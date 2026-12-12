// geo visibility — does an AI assistant name and cite a brand?
//
// The page analysis answers "could an AI read and cite this page". This part
// measures the other side: buyer questions are put to an assistant with web
// search, several times each, and every answer is read for three things:
// was a page of the brand among the search results (retrieved), was one cited
// as a source (cited), and does the answer name the brand (mentioned).
//
// Everything here is pure: the assistant is passed in as an `Ask` function
// (cli/visibility-ask.ts holds the real one), so the evaluation is testable
// without a network.

export const VISIBILITY_FORMAT = 'geo-visibility/1';

export interface BrandConfig {
  name: string;
  /** Other spellings that count as a mention ("Netnode AG"). */
  aliases?: string[];
  /** Domains of the brand, without scheme; subdomains are included. */
  domains?: string[];
}

export interface PromptConfig {
  id: string;
  text: string;
  /** Questions with the same topic are wordings of one thing and are read together. */
  topic?: string;
  /** Where the question comes from: "Search Console", "Kundenanfrage", "Recherche". */
  source?: string;
  /** Who would ask it ("Medien", "Landwirte"): the results are also read per audience. */
  audience?: string;
}

export interface VisibilityConfig {
  brand: BrandConfig;
  competitors: BrandConfig[];
  prompts: PromptConfig[];
  /** ISO country code for the search location, e.g. CH. */
  country?: string;
  /** How often each prompt is asked. Answers vary, one run says little. */
  runs: number;
  /** How often each prompt is asked without web search: what the model knows on its own. */
  recallRuns: number;
  /** Who the brand wants to reach, as agreed in the interview; questions refer to them by name. */
  audiences?: Audience[];
}

/** A group of people who ask an assistant, and what they want to know. */
export interface Audience {
  name: string;
  description: string;
}

export interface SourceRef {
  url: string;
  title: string;
}

/** What one request to the assistant returned, before evaluation. */
export interface RawAnswer {
  text: string;
  queries: string[];
  results: SourceRef[];
  citations: SourceRef[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  searches: number;
}

/** `search`: with web search, as in the app. `recall`: without, from the model's own knowledge. */
export type AskMode = 'search' | 'recall';
export type Ask = (prompt: string, mode?: AskMode) => Promise<RawAnswer>;

/** How an answer speaks of a brand it names. */
export type MentionKind = 'recommended' | 'mentioned' | 'negative';
export const MENTION_KINDS: MentionKind[] = ['recommended', 'mentioned', 'negative'];

/** A second reading of one answer, by a model: the text search only finds names. */
export interface Judgement {
  /** For the tracked brands the text search found; `other` = the word does not mean the brand here. */
  brands: { name: string; kind: MentionKind | 'other' }[];
  /** Comparable brands the answer names that are not tracked. */
  others: string[];
  /** Checkable statements the answer makes about the brand. */
  claims: string[];
  inputTokens: number;
  outputTokens: number;
}

export type Judge = (input: { question: string; answer: string; brand: BrandConfig; found: string[] }) => Promise<Judgement>;

/** What the assistant proposes for a brand it was only given the name or website of. */
export interface BrandSuggestion {
  name: string;
  aliases: string[];
  domains: string[];
  country: string;
  /** In two or three sentences: what the brand is and does. Shown in the interview and handed to the question writer. */
  summary: string;
  /** Proposals for the interview: who asks, and about what. */
  audiences: Audience[];
  topics: Audience[];
  prompts: { text: string; topic: string; source: string; audience: string }[];
  competitors: { name: string; domains: string[]; aliases: string[] }[];
}

/** What the interview settled; the questions are written from it. */
export interface QuestionBrief {
  name: string;
  aliases: string[];
  domains: string[];
  country: string;
  summary: string;
  audiences: Audience[];
  topics: Audience[];
  /** What people really searched for; questions resting on one are marked. */
  queries: string[];
}

export type WriteQuestions = (brief: QuestionBrief) => Promise<BrandSuggestion['prompts']>;

/** `queries`: what people really searched for (a Search Console export); questions are built on them. */
export type Suggest = (input: string, queries?: string[]) => Promise<BrandSuggestion>;

export interface AnswerEntry {
  run: number;
  /** When the question was asked. Answers of one run can stem from several days. */
  askedAt?: string;
  /** Asked without web search. */
  recall?: true;
  error?: string;
  model?: string;
  text?: string;
  queries?: string[];
  /** Tracked brands the answer names, in the order they first appear. */
  mentioned?: string[];
  /** 1 = the brand is the first tracked brand named; null = not named. */
  brandRank?: number | null;
  brandCited?: boolean;
  brandRetrieved?: boolean;
  cited?: SourceRef[];
  retrieved?: SourceRef[];
  /** From the judge: how the answer speaks of each brand in `mentioned`. */
  kinds?: Record<string, MentionKind>;
  brandKind?: MentionKind | null;
  /** From the judge: comparable brands named that are not tracked. */
  others?: string[];
  /** From the judge: statements about the brand, to be checked by a person. */
  claims?: string[];
  judgeError?: string;
  /** A person confirmed or corrected `brandKind`. */
  kindReviewed?: true;
}

export interface PromptResult {
  id: string;
  text: string;
  topic?: string;
  source?: string;
  audience?: string;
  /** Answers with web search; every count below refers to them. */
  answers: AnswerEntry[];
  /** Answers without an error. */
  answered: number;
  mentioned: number;
  cited: number;
  retrieved: number;
  /** Answers naming each competitor. */
  competitors: Record<string, number>;
  /** How the answers naming the brand speak of it; only with a judge. */
  kinds?: Record<MentionKind, number>;
  /** The same question without web search. */
  recall?: { answers: AnswerEntry[]; answered: number; mentioned: number };
}

/** A statement about the brand and what a person made of it. */
export interface ClaimReview {
  verdict: 'true' | 'false' | 'open';
  note?: string;
}

/** An answer copied from the assistant's own app, to see whether the API measures the same. */
export interface AppCheck {
  promptId: string;
  app: string;
  text: string;
  checkedAt: string;
  mentioned: string[];
  brandMentioned: boolean;
}

/** One page through the page analysis (cli/visibility-evidence.ts). */
export interface PageCheck {
  url: string;
  status: 'ok' | 'error';
  error?: string;
  score?: number;
  /** Criterion id → met. */
  checks?: Record<string, boolean>;
  /** Keys of the recommendations the analysis fires; kept for the brand's own pages. */
  findings?: string[];
}

/** What kind of site a cited domain is. `own` and `competitor` follow from the config. */
export const SOURCE_KINDS = ['authority', 'science', 'media', 'encyclopedia', 'association', 'company', 'directory', 'community', 'other'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
/** Sorts cited domains into kinds; domains it leaves out stay unsorted. */
export type Classify = (domains: { domain: string; title?: string }[]) => Promise<Record<string, SourceKind>>;

export interface Evidence {
  checkedAt: string;
  /** The brand's own site: are AI crawlers let in? */
  crawlers?: { url: string; status: 'open' | 'blocked' | 'unknown'; findings: string[] };
  /** Per question with a gap: the brand's page next to the pages cited instead. */
  comparisons: { promptId: string; own: PageCheck | null; others: PageCheck[] }[];
  /** The brand's pages the answers cite or the search found, through the page analysis. */
  pages?: PageCheck[];
  /** Cited third-party domain → kind of site. */
  sourceKinds?: Record<string, SourceKind>;
}

export interface DomainStat {
  domain: string;
  /** Brand name, a competitor's name, or null for a third party. */
  owner: string | null;
  cited: number;
  retrieved: number;
}

export interface PageStat {
  url: string;
  title: string;
  owner: string | null;
  cited: number;
  prompts: string[];
}

export interface VisibilitySnapshot {
  format: typeof VISIBILITY_FORMAT;
  createdAt: string;
  label?: string;
  analyzerVersion: string;
  engine: { provider: string; model: string; tool: string; effort: string; country?: string };
  brand: BrandConfig;
  competitors: BrandConfig[];
  /** Answers per question with web search, over all waves. */
  runs: number;
  /** Answers per question without web search. */
  recallRuns?: number;
  audiences?: Audience[];
  /** Written by us for the customer; shown in the customer report. */
  assessment?: { text: string; author?: string; updatedAt: string };
  /** Claim id (see claimsOf; derived from the sentence) → review. */
  claimReviews?: Record<string, ClaimReview>;
  appChecks?: AppCheck[];
  /** A proposal for the assessment, written by a model from the run's figures; a person adopts or rewrites it. */
  assessmentDraft?: { text: string; model: string; createdAt: string };
  /** When a person declared the review of this run finished. */
  reviewedAt?: string;
  evidence?: Evidence;
  summary: {
    answers: number;
    errors: number;
    /** Share of answers naming the brand, 0–100. */
    visibility: number | null;
    /** Share of answers citing a page of the brand. */
    cited: number | null;
    /** Share of answers whose search results held a page of the brand. */
    retrieved: number | null;
    /** Brand mentions among all mentions of tracked brands. */
    shareOfVoice: number | null;
    /** Answers naming each tracked brand, the brand included. */
    mentions: Record<string, number>;
    /** How the answers naming the brand speak of it; only with a judge. */
    kinds?: Record<MentionKind, number>;
    /** Brands the answers name that are not tracked, most named first. */
    discovered?: { name: string; answers: number }[];
    /** Without web search: what the model says from its own knowledge. */
    recall?: { answers: number; errors: number; visibility: number | null; mentions: Record<string, number> };
  };
  prompts: PromptResult[];
  domains: DomainStat[];
  pages: PageStat[];
  usage: { inputTokens: number; outputTokens: number; searches: number };
}

export class VisibilityConfigError extends Error {}

// Five answers per question and wave: fewer and one odd answer moves the
// share of a question by a third.
export const DEFAULT_RUNS = 5;
export const DEFAULT_RECALL_RUNS = 3;

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** "https://www.Example.com/x" → "example.com". */
export function normalizeDomain(input: string): string {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '');
  if (!DOMAIN_RE.test(host)) throw new VisibilityConfigError(`Keine gültige Domain: ${input}`);
  return host;
}

export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function parseBrand(value: unknown, where: string): BrandConfig {
  const raw = typeof value === 'string' ? { name: value } : value;
  if (!raw || typeof raw !== 'object') throw new VisibilityConfigError(`${where}: Name oder { name, aliases, domains } erwartet`);
  const { name, aliases, domains } = raw as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) throw new VisibilityConfigError(`${where}: name fehlt`);
  const list = (v: unknown, key: string): string[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new VisibilityConfigError(`${where}.${key}: Liste von Texten erwartet`);
    return (v as string[]).map((x) => x.trim()).filter(Boolean);
  };
  return { name: name.trim(), aliases: list(aliases, 'aliases'), domains: list(domains, 'domains').map(normalizeDomain) };
}

/** Reads a config file's content; throws VisibilityConfigError with a usable message. */
export function parseVisibilityConfig(json: string, name = 'config'): VisibilityConfig {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new VisibilityConfigError(`${name}: kein gültiges JSON`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new VisibilityConfigError(`${name}: Objekt erwartet`);
  const brand = parseBrand(raw.brand, 'brand');
  const competitorsRaw = raw.competitors ?? [];
  if (!Array.isArray(competitorsRaw)) throw new VisibilityConfigError('competitors: Liste erwartet');
  const competitors = competitorsRaw.map((c, i) => parseBrand(c, `competitors[${i}]`));
  const names = [brand, ...competitors].map((b) => b.name.toLowerCase());
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new VisibilityConfigError(`Marke doppelt: ${twice}`);

  if (!Array.isArray(raw.prompts) || raw.prompts.length === 0) throw new VisibilityConfigError('prompts: mindestens eine Frage');
  const seen = new Set<string>();
  const prompts = raw.prompts.map((p, i): PromptConfig => {
    const text = typeof p === 'string' ? p : (p as { text?: unknown })?.text;
    if (typeof text !== 'string' || !text.trim()) throw new VisibilityConfigError(`prompts[${i}]: Text fehlt`);
    const given = typeof p === 'object' && p !== null ? (p as { id?: unknown }).id : undefined;
    const id = typeof given === 'string' && given.trim() ? given.trim() : `p${i + 1}`;
    if (seen.has(id)) throw new VisibilityConfigError(`prompts: id doppelt (${id})`);
    seen.add(id);
    const extra = (key: 'topic' | 'source' | 'audience') => {
      const v = typeof p === 'object' && p !== null ? (p as Record<string, unknown>)[key] : undefined;
      return typeof v === 'string' && v.trim() ? { [key]: v.trim() } : {};
    };
    return { id, text: text.trim(), ...extra('topic'), ...extra('source'), ...extra('audience') };
  });

  const runs = raw.runs === undefined ? DEFAULT_RUNS : raw.runs;
  if (typeof runs !== 'number' || !Number.isInteger(runs) || runs < 1 || runs > 20) throw new VisibilityConfigError('runs: ganze Zahl von 1 bis 20');
  const recallRuns = raw.recallRuns === undefined ? DEFAULT_RECALL_RUNS : raw.recallRuns;
  if (typeof recallRuns !== 'number' || !Number.isInteger(recallRuns) || recallRuns < 0 || recallRuns > 20) throw new VisibilityConfigError('recallRuns: ganze Zahl von 0 bis 20');
  const country = raw.country === undefined ? undefined : String(raw.country).trim().toUpperCase();
  if (country !== undefined && !/^[A-Z]{2}$/.test(country)) throw new VisibilityConfigError('country: ISO-Code mit zwei Buchstaben, z.B. CH');
  const audiences = cleanNamed(raw.audiences);
  return { brand, competitors, prompts, country, runs, recallRuns, ...(audiences.length ? { audiences } : {}) };
}

/** Names with a description (audiences, topics) from loose input: trimmed, one line each, no doubles. */
export function cleanNamed(value: unknown, max = 12): Audience[] {
  const seen = new Set<string>();
  const line = (v: unknown, length: number) => (typeof v === 'string' ? v.replace(/[|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, length) : '');
  return (Array.isArray(value) ? value : [])
    .flatMap((item) => {
      const o = (typeof item === 'string' ? { name: item } : item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const name = line(o.name, 60);
      if (!name || seen.has(name.toLowerCase())) return [];
      seen.add(name.toLowerCase());
      return [{ name, description: line(o.description, 400) }];
    })
    .slice(0, max);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Position of the first mention of a brand in a text, or -1. A name counts
 * only as a whole word ("Enigma" not in "Enigmatic"); a domain of the brand
 * written out in the answer counts too.
 */
export function firstMention(text: string, brand: BrandConfig): number {
  const terms = [brand.name, ...(brand.aliases ?? []), ...(brand.domains ?? [])].filter(Boolean);
  let first = -1;
  for (const term of terms) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(term).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu');
    const hit = re.exec(text);
    if (hit && (first === -1 || hit.index < first)) first = hit.index;
  }
  return first;
}

export function ownsHost(brand: BrandConfig, host: string | null): boolean {
  if (!host) return false;
  return (brand.domains ?? []).some((d) => host === d || host.endsWith(`.${d}`));
}

function dedupe(refs: SourceRef[]): SourceRef[] {
  const seen = new Set<string>();
  return refs.filter((r) => hostOf(r.url) !== null && !seen.has(r.url) && Boolean(seen.add(r.url)));
}

/** Reads one answer for mentions, citations and search results. */
export function evaluateAnswer(raw: RawAnswer, config: Pick<VisibilityConfig, 'brand' | 'competitors'>, run: number, askedAt?: string): AnswerEntry {
  const tracked = [config.brand, ...config.competitors];
  const mentioned = tracked
    .map((b) => ({ name: b.name, at: firstMention(raw.text, b) }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((m) => m.name);
  const rank = mentioned.indexOf(config.brand.name);
  const cited = dedupe(raw.citations);
  const retrieved = dedupe(raw.results);
  return {
    run,
    ...(askedAt ? { askedAt } : {}),
    model: raw.model,
    text: raw.text,
    queries: raw.queries,
    mentioned,
    brandRank: rank === -1 ? null : rank + 1,
    brandCited: cited.some((c) => ownsHost(config.brand, hostOf(c.url))),
    brandRetrieved: retrieved.some((c) => ownsHost(config.brand, hostOf(c.url))),
    cited,
    retrieved,
  };
}

/**
 * Folds the judge's reading into an answer: a name that does not mean the
 * brand here is no mention, every other one gets its kind. Brands the judge
 * adds count only when the answer really contains them.
 */
export function applyJudgement(entry: AnswerEntry, judgement: Judgement, config: Pick<VisibilityConfig, 'brand' | 'competitors'>): AnswerEntry {
  const tracked = [config.brand, ...config.competitors];
  const kindOf = new Map(judgement.brands.map((b) => [b.name.toLowerCase(), b.kind]));
  const mentioned = (entry.mentioned ?? []).filter((name) => kindOf.get(name.toLowerCase()) !== 'other');
  const kinds = Object.fromEntries(mentioned.map((name) => [name, (kindOf.get(name.toLowerCase()) ?? 'mentioned') as MentionKind]));
  const rank = mentioned.indexOf(config.brand.name);
  const text = entry.text ?? '';
  const seen = new Set<string>();
  const others = judgement.others
    .map((name) => name.trim())
    .filter((name) => name.length > 1 && name.length <= 80 && firstMention(text, { name }) >= 0 && !tracked.some((b) => firstMention(name, b) >= 0))
    .filter((name) => !seen.has(name.toLowerCase()) && Boolean(seen.add(name.toLowerCase())))
    .slice(0, 20);
  // A statement has to name the brand: without the name it cannot be checked on its own, and it may be about someone else.
  const claims = rank === -1 ? [] : [...new Set(judgement.claims.map((c) => c.trim()).filter((c) => c && firstMention(c, config.brand) >= 0))].slice(0, 4);
  return {
    ...entry,
    mentioned,
    brandRank: rank === -1 ? null : rank + 1,
    kinds,
    brandKind: kinds[config.brand.name] ?? null,
    ...(entry.recall ? {} : { others }),
    claims,
  };
}

export const percent = (part: number, whole: number): number | null => (whole === 0 ? null : Math.round((part / whole) * 100));

function kindCounts(answers: AnswerEntry[]): Record<MentionKind, number> | undefined {
  const judged = answers.filter((a) => a.brandKind);
  if (judged.length === 0) return undefined;
  return Object.fromEntries(MENTION_KINDS.map((k) => [k, judged.filter((a) => a.brandKind === k).length])) as Record<MentionKind, number>;
}

function summarizePrompt(prompt: PromptConfig, answers: AnswerEntry[], recall: AnswerEntry[], competitors: BrandConfig[]): PromptResult {
  const ok = answers.filter((a) => !a.error);
  const recallOk = recall.filter((a) => !a.error);
  const kinds = kindCounts(ok);
  return {
    id: prompt.id,
    text: prompt.text,
    ...(prompt.topic ? { topic: prompt.topic } : {}),
    ...(prompt.source ? { source: prompt.source } : {}),
    ...(prompt.audience ? { audience: prompt.audience } : {}),
    answers,
    answered: ok.length,
    mentioned: ok.filter((a) => a.brandRank != null).length,
    cited: ok.filter((a) => a.brandCited).length,
    retrieved: ok.filter((a) => a.brandRetrieved).length,
    competitors: Object.fromEntries(competitors.map((c) => [c.name, ok.filter((a) => a.mentioned?.includes(c.name)).length])),
    ...(kinds ? { kinds } : {}),
    ...(recall.length ? { recall: { answers: recall, answered: recallOk.length, mentioned: recallOk.filter((a) => a.brandRank != null).length } } : {}),
  };
}

/** Turns the evaluated answers into the snapshot: totals, domains and pages. */
export function buildVisibilitySnapshot(input: {
  config: VisibilityConfig;
  answers: Map<string, AnswerEntry[]>;
  /** Answers without web search, per prompt. */
  recall?: Map<string, AnswerEntry[]>;
  engine: VisibilitySnapshot['engine'];
  usage: VisibilitySnapshot['usage'];
  analyzerVersion: string;
  label?: string;
  createdAt?: string;
  /** What people added to an earlier state of this run. */
  carry?: Pick<VisibilitySnapshot, 'assessment' | 'assessmentDraft' | 'claimReviews' | 'appChecks' | 'reviewedAt' | 'evidence'>;
}): VisibilitySnapshot {
  const { config } = input;
  const tracked = [config.brand, ...config.competitors];
  const ownerOf = (host: string | null): string | null => tracked.find((b) => ownsHost(b, host))?.name ?? null;
  const prompts = config.prompts.map((p) => summarizePrompt(p, input.answers.get(p.id) ?? [], input.recall?.get(p.id) ?? [], config.competitors));

  const all = prompts.flatMap((p) => p.answers);
  const ok = all.filter((a) => !a.error);
  const mentions = Object.fromEntries(tracked.map((b) => [b.name, ok.filter((a) => a.mentioned?.includes(b.name)).length]));
  const totalMentions = Object.values(mentions).reduce((a, b) => a + b, 0);
  const kinds = kindCounts(ok);

  const found = new Map<string, { name: string; answers: number }>();
  for (const answer of ok) {
    for (const name of answer.others ?? []) {
      const hit = found.get(name.toLowerCase()) ?? { name, answers: 0 };
      hit.answers++;
      found.set(name.toLowerCase(), hit);
    }
  }
  const discovered = [...found.values()].sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name)).slice(0, 30);

  const recallAll = prompts.flatMap((p) => p.recall?.answers ?? []);
  const recallOk = recallAll.filter((a) => !a.error);
  const recallMentions = Object.fromEntries(tracked.map((b) => [b.name, recallOk.filter((a) => a.mentioned?.includes(b.name)).length]));
  const { carry } = input;

  const domains = new Map<string, DomainStat>();
  const pages = new Map<string, PageStat>();
  for (const prompt of prompts) {
    for (const answer of prompt.answers) {
      if (answer.error) continue;
      // Per answer a domain counts once, however many of its pages appear.
      const citedHosts = new Set((answer.cited ?? []).map((c) => hostOf(c.url)!));
      const retrievedHosts = new Set((answer.retrieved ?? []).map((c) => hostOf(c.url)!));
      for (const host of new Set([...citedHosts, ...retrievedHosts])) {
        const stat = domains.get(host) ?? { domain: host, owner: ownerOf(host), cited: 0, retrieved: 0 };
        if (citedHosts.has(host)) stat.cited++;
        if (retrievedHosts.has(host)) stat.retrieved++;
        domains.set(host, stat);
      }
      for (const ref of answer.cited ?? []) {
        const stat = pages.get(ref.url) ?? { url: ref.url, title: ref.title, owner: ownerOf(hostOf(ref.url)), cited: 0, prompts: [] };
        stat.cited++;
        if (!stat.prompts.includes(prompt.id)) stat.prompts.push(prompt.id);
        pages.set(ref.url, stat);
      }
    }
  }

  return {
    format: VISIBILITY_FORMAT,
    createdAt: input.createdAt ?? new Date().toISOString(),
    label: input.label,
    analyzerVersion: input.analyzerVersion,
    engine: input.engine,
    brand: config.brand,
    competitors: config.competitors,
    runs: config.runs,
    ...(config.recallRuns ? { recallRuns: config.recallRuns } : {}),
    ...(config.audiences?.length ? { audiences: config.audiences } : {}),
    ...(carry?.assessment ? { assessment: carry.assessment } : {}),
    ...(carry?.assessmentDraft ? { assessmentDraft: carry.assessmentDraft } : {}),
    ...(carry?.claimReviews ? { claimReviews: carry.claimReviews } : {}),
    ...(carry?.appChecks ? { appChecks: carry.appChecks } : {}),
    ...(carry?.reviewedAt ? { reviewedAt: carry.reviewedAt } : {}),
    ...(carry?.evidence ? { evidence: carry.evidence } : {}),
    summary: {
      answers: ok.length,
      errors: all.length - ok.length,
      visibility: percent(mentions[config.brand.name], ok.length),
      cited: percent(ok.filter((a) => a.brandCited).length, ok.length),
      retrieved: percent(ok.filter((a) => a.brandRetrieved).length, ok.length),
      shareOfVoice: percent(mentions[config.brand.name], totalMentions),
      mentions,
      ...(kinds ? { kinds } : {}),
      ...(ok.some((a) => a.others) ? { discovered } : {}),
      ...(recallAll.length ? { recall: { answers: recallOk.length, errors: recallAll.length - recallOk.length, visibility: percent(recallMentions[config.brand.name], recallOk.length), mentions: recallMentions } } : {}),
    },
    prompts,
    domains: [...domains.values()].sort((a, b) => b.cited - a.cited || b.retrieved - a.retrieved || a.domain.localeCompare(b.domain)),
    pages: [...pages.values()].sort((a, b) => b.cited - a.cited || a.url.localeCompare(b.url)),
    usage: input.usage,
  };
}

export class VisibilityAbort extends Error {}

/**
 * Asks every prompt `runs` times with web search and `recallRuns` times
 * without, a few requests at once. The requests go round the questions
 * (every question once, then again) so that two answers to one question are
 * not produced side by side from the same search results. A failed request
 * becomes an answer with `error`; a VisibilityAbort (wrong key, no credit)
 * stops the whole run, since every further request would fail the same way.
 *
 * With a `judge`, every answer is read a second time: is the name meant as
 * the brand, how does the answer speak of it, who else is named.
 */
export async function runVisibility(input: {
  config: VisibilityConfig;
  ask: Ask;
  judge?: Judge;
  concurrency?: number;
  /** Answers a prompt already has, when a wave is added to a run. */
  existing?: (promptId: string, mode: AskMode) => number;
  now?: () => string;
  onAnswer?: (prompt: PromptConfig, answer: AnswerEntry, done: number, total: number) => void;
}): Promise<{ answers: Map<string, AnswerEntry[]>; recall: Map<string, AnswerEntry[]>; usage: VisibilitySnapshot['usage'] }> {
  const { config, ask, judge } = input;
  const now = input.now ?? (() => new Date().toISOString());
  const rounds = (count: number, mode: AskMode) =>
    Array.from({ length: count }, (_, i) => config.prompts.map((prompt) => ({ prompt, mode, run: (input.existing?.(prompt.id, mode) ?? 0) + i + 1 }))).flat();
  const jobs = [...rounds(config.runs, 'search'), ...rounds(config.recallRuns ?? 0, 'recall')];
  const answers = new Map<string, AnswerEntry[]>(config.prompts.map((p) => [p.id, []]));
  const recall = new Map<string, AnswerEntry[]>(config.prompts.map((p) => [p.id, []]));
  const usage = { inputTokens: 0, outputTokens: 0, searches: 0 };
  let next = 0;
  let done = 0;
  let aborted: VisibilityAbort | null = null;

  const worker = async () => {
    while (next < jobs.length && !aborted) {
      const job = jobs[next++];
      let entry: AnswerEntry;
      try {
        const raw = await ask(job.prompt.text, job.mode);
        usage.inputTokens += raw.inputTokens;
        usage.outputTokens += raw.outputTokens;
        usage.searches += raw.searches;
        entry = evaluateAnswer(raw, config, job.run, now());
        if (job.mode === 'recall') entry.recall = true;
        if (judge) {
          try {
            const judgement = await judge({ question: job.prompt.text, answer: raw.text, brand: config.brand, found: entry.mentioned ?? [] });
            usage.inputTokens += judgement.inputTokens;
            usage.outputTokens += judgement.outputTokens;
            entry = applyJudgement(entry, judgement, config);
          } catch (err) {
            if (err instanceof VisibilityAbort) throw err;
            entry.judgeError = err instanceof Error ? err.message : String(err);
          }
        }
      } catch (err) {
        if (err instanceof VisibilityAbort) {
          aborted = err;
          return;
        }
        entry = { run: job.run, askedAt: now(), ...(job.mode === 'recall' ? { recall: true as const } : {}), error: err instanceof Error ? err.message : String(err) };
      }
      (job.mode === 'recall' ? recall : answers).get(job.prompt.id)!.push(entry);
      input.onAnswer?.(job.prompt, entry, ++done, jobs.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(input.concurrency ?? 3, jobs.length)) }, worker));
  if (aborted) throw aborted;
  for (const list of [...answers.values(), ...recall.values()]) list.sort((a, b) => a.run - b.run);
  return { answers, recall, usage };
}

/** The config a run was made with, read back from the run. */
export function configOfSnapshot(s: VisibilitySnapshot): VisibilityConfig {
  return {
    brand: s.brand,
    competitors: s.competitors,
    prompts: s.prompts.map((p) => ({ id: p.id, text: p.text, ...(p.topic ? { topic: p.topic } : {}), ...(p.source ? { source: p.source } : {}), ...(p.audience ? { audience: p.audience } : {}) })),
    country: s.engine.country,
    runs: s.runs,
    recallRuns: s.recallRuns ?? 0,
    ...(s.audiences?.length ? { audiences: s.audiences } : {}),
  };
}

/**
 * Topic, origin and audience are labels of a question, not part of what was
 * measured: a run takes them from the current config wherever the question
 * (id and text) is still the same, so labels added later reach stored runs.
 */
export function labelQuestions(s: VisibilitySnapshot, config: VisibilityConfig): VisibilitySnapshot {
  const current = new Map(config.prompts.map((p) => [p.id, p]));
  const { audiences: _audiences, ...run } = s;
  return {
    ...run,
    ...(config.audiences?.length ? { audiences: config.audiences } : {}),
    prompts: s.prompts.map((p) => {
      const now = current.get(p.id);
      if (!now || now.text !== p.text) return p;
      const { topic: _topic, source: _source, audience: _audience, ...rest } = p;
      return { ...rest, ...(now.topic ? { topic: now.topic } : {}), ...(now.source ? { source: now.source } : {}), ...(now.audience ? { audience: now.audience } : {}) };
    }),
  };
}

/** Recomputes every total from the answers a run holds, e.g. after a review changed one. */
export function rebuildSnapshot(s: VisibilitySnapshot): VisibilitySnapshot {
  const counts = (pick: (p: PromptResult) => AnswerEntry[]) => Math.max(0, ...s.prompts.map((p) => pick(p).length));
  return buildVisibilitySnapshot({
    config: { ...configOfSnapshot(s), runs: counts((p) => p.answers), recallRuns: counts((p) => p.recall?.answers ?? []) },
    answers: new Map(s.prompts.map((p) => [p.id, p.answers])),
    recall: new Map(s.prompts.map((p) => [p.id, p.recall?.answers ?? []])),
    engine: s.engine,
    usage: s.usage,
    analyzerVersion: s.analyzerVersion,
    label: s.label,
    createdAt: s.createdAt,
    carry: s,
  });
}

/**
 * Adds a wave of answers, asked on another day, to a run. Answers of one
 * afternoon share their search results; spread over days they are closer to
 * independent, and the share says more.
 */
export function mergeWave(s: VisibilitySnapshot, wave: { answers: Map<string, AnswerEntry[]>; recall: Map<string, AnswerEntry[]>; usage: VisibilitySnapshot['usage'] }): VisibilitySnapshot {
  const prompts = s.prompts.map((p) => ({
    ...p,
    answers: [...p.answers, ...(wave.answers.get(p.id) ?? [])],
    recall: { answers: [...(p.recall?.answers ?? []), ...(wave.recall.get(p.id) ?? [])], answered: 0, mentioned: 0 },
  }));
  const usage = { inputTokens: s.usage.inputTokens + wave.usage.inputTokens, outputTokens: s.usage.outputTokens + wave.usage.outputTokens, searches: s.usage.searches + wave.usage.searches };
  return rebuildSnapshot({ ...s, prompts, usage });
}

/** The days on which the answers of a run were collected, oldest first. */
export function daysOf(s: VisibilitySnapshot): string[] {
  const days = new Set<string>();
  for (const p of s.prompts) for (const a of p.answers) if (!a.error) days.add((a.askedAt ?? s.createdAt).slice(0, 10));
  return [...days].sort();
}

/** Every model that answered, with its number of answers: a fallback model shows up here. */
export function modelsOf(s: VisibilitySnapshot): { model: string; answers: number }[] {
  const counts = new Map<string, number>();
  for (const p of s.prompts) for (const a of p.answers) if (!a.error) counts.set(a.model ?? s.engine.model, (counts.get(a.model ?? s.engine.model) ?? 0) + 1);
  return [...counts].map(([model, answers]) => ({ model, answers })).sort((a, b) => b.answers - a.answers);
}

export interface Interval {
  /** Share in percent, rounded. */
  share: number;
  /** 95 % range in percent, rounded. */
  low: number;
  high: number;
  /** Unrounded share and the number of independent answers the range rests on. */
  p: number;
  n: number;
}

/** Wilson score interval for k of n; n may be fractional (an effective sample size). */
export function wilson(p: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 1];
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (centre - spread) / denom), Math.min(1, (centre + spread) / denom)];
}

/**
 * The range a share could lie in, from counts per question. Answers to the
 * same question resemble each other, so ten answers to two questions carry
 * less than ten answers to ten: the sample is shrunk by the design effect
 * 1 + (m − 1) · ICC before the Wilson interval is taken.
 */
export function intervalOf(clusters: { k: number; n: number }[]): Interval | null {
  const used = clusters.filter((c) => c.n > 0);
  const total = used.reduce((a, c) => a + c.n, 0);
  if (total === 0) return null;
  const p = used.reduce((a, c) => a + c.k, 0) / total;
  const c = used.length;
  let icc = 0;
  if (c > 1 && total > c) {
    const msb = used.reduce((a, x) => a + x.n * (x.k / x.n - p) ** 2, 0) / (c - 1);
    const msw = used.reduce((a, x) => a + x.k * (1 - x.k / x.n), 0) / (total - c);
    const n0 = (total - used.reduce((a, x) => a + x.n * x.n, 0) / total) / (c - 1);
    const denom = msb + (n0 - 1) * msw;
    // All answers alike (0 % or 100 %): nothing shows that answers to one
    // question differ at all, so only the questions count.
    icc = denom > 0 ? Math.min(1, Math.max(0, (msb - msw) / denom)) : 1;
  }
  const n = total / (1 + (total / c - 1) * icc);
  const [low, high] = wilson(p, n);
  return { share: Math.round(p * 100), low: Math.round(low * 100), high: Math.round(high * 100), p, n };
}

export type Metric = 'mentioned' | 'cited' | 'retrieved' | 'recall';

export function intervalFor(s: Pick<VisibilitySnapshot, 'prompts'>, metric: Metric): Interval | null {
  return intervalOf(s.prompts.map((p) => (metric === 'recall' ? { k: p.recall?.mentioned ?? 0, n: p.recall?.answered ?? 0 } : { k: p[metric], n: p.answered })));
}

/**
 * The change between two shares in percentage points with its 95 % range
 * (Newcombe). `clear` is true only when that range excludes zero: anything
 * less is within what two runs of the same state would show.
 */
export function changeOf(now: Interval, before: Interval): { delta: number; low: number; high: number; clear: boolean } {
  const [l1, u1] = wilson(now.p, now.n);
  const [l2, u2] = wilson(before.p, before.n);
  const d = now.p - before.p;
  const low = d - Math.sqrt((now.p - l1) ** 2 + (u2 - before.p) ** 2);
  const high = d + Math.sqrt((u1 - now.p) ** 2 + (before.p - l2) ** 2);
  return { delta: Math.round(d * 100), low: Math.round(low * 100), high: Math.round(high * 100), clear: low > 0 || high < 0 };
}

export interface TopicResult {
  topic: string;
  prompts: PromptResult[];
  answered: number;
  mentioned: number;
}

/** Questions read together by topic; a question without one stands alone. */
export function topicsOf(s: VisibilitySnapshot): TopicResult[] {
  const topics = new Map<string, TopicResult>();
  for (const p of s.prompts) {
    if (p.answered === 0) continue;
    const key = p.topic ?? `\u0000${p.id}`;
    const hit = topics.get(key) ?? { topic: p.topic ?? '', prompts: [], answered: 0, mentioned: 0 };
    hit.prompts.push(p);
    hit.answered += p.answered;
    hit.mentioned += p.mentioned;
    topics.set(key, hit);
  }
  return [...topics.values()];
}

export interface AudienceResult {
  audience: string;
  prompts: PromptResult[];
  answered: number;
  mentioned: Interval | null;
  cited: Interval | null;
}

/** The results per audience, in the order the audiences first appear; empty when no question names one. */
export function audiencesOf(s: VisibilitySnapshot): AudienceResult[] {
  const groups = new Map<string, PromptResult[]>();
  for (const p of s.prompts) {
    if (!p.audience || p.answered === 0) continue;
    groups.set(p.audience, [...(groups.get(p.audience) ?? []), p]);
  }
  return [...groups].map(([audience, prompts]) => ({
    audience,
    prompts,
    answered: prompts.reduce((a, p) => a + p.answered, 0),
    mentioned: intervalFor({ prompts }, 'mentioned'),
    cited: intervalFor({ prompts }, 'cited'),
  }));
}

export interface OwnPage {
  url: string;
  title: string;
  /** Answers that give the page as a source, and answers whose search found it. */
  cited: number;
  retrieved: number;
  /** Questions with at least one answer citing the page. */
  prompts: string[];
}

/** The brand's own pages in the answers, most cited first. Per answer a page counts once. */
export function ownPagesOf(s: VisibilitySnapshot): OwnPage[] {
  const pages = new Map<string, OwnPage>();
  const own = (ref: SourceRef) => ownsHost(s.brand, hostOf(ref.url));
  for (const p of s.prompts) {
    for (const a of p.answers) {
      if (a.error) continue;
      const cited = new Map((a.cited ?? []).filter(own).map((r) => [r.url, r]));
      const retrieved = new Map((a.retrieved ?? []).filter(own).map((r) => [r.url, r]));
      for (const [url, ref] of new Map([...retrieved, ...cited])) {
        const page = pages.get(url) ?? { url, title: ref.title, cited: 0, retrieved: 0, prompts: [] };
        if (cited.has(url)) {
          page.cited++;
          if (!page.prompts.includes(p.id)) page.prompts.push(p.id);
        }
        if (retrieved.has(url)) page.retrieved++;
        pages.set(url, page);
      }
    }
  }
  return [...pages.values()].sort((a, b) => b.cited - a.cited || b.retrieved - a.retrieved || a.url.localeCompare(b.url));
}

/**
 * Own pages that look like one page under several addresses: the same path
 * apart from a trailing slash, the query, or a counter a CMS appends
 * ("/fakten" and "/fakten-0"). Citations spread over them.
 */
export function duplicatePages(pages: { url: string }[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const { url } of pages) {
    let key: string;
    try {
      const u = new URL(url);
      key = u.hostname.replace(/^www\./, '') + u.pathname.toLowerCase().replace(/\/+$/, '').replace(/-\d$/, '');
    } catch {
      continue;
    }
    groups.set(key, [...(groups.get(key) ?? []), url]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

const AUTHORITY = /(^|\.)(admin\.ch|gov|gov\.[a-z]{2}|gv\.at|bund\.de|europa\.eu|who\.int|un\.org|oecd\.org)$|^(www\.)?(sg|zh|be|lu|ag|bs|bl|gr|ti|vd|vs|ge|fr|so|sz|zg|ur|ow|nw|gl|sh|ar|ai|tg|ne|ju)\.ch$/;
const ENCYCLOPEDIA = /(^|\.)(wikipedia\.org|wikidata\.org|britannica\.com)$/;

/** The kind of a cited domain: from the config, then from the classification of the run, then from a few sure rules. */
export function sourceKindOf(s: VisibilitySnapshot, domain: string): SourceKind | 'own' | 'competitor' | null {
  if (ownsHost(s.brand, domain)) return 'own';
  if (s.competitors.some((c) => ownsHost(c, domain))) return 'competitor';
  const kind = s.evidence?.sourceKinds?.[domain];
  if (kind && (SOURCE_KINDS as readonly string[]).includes(kind)) return kind;
  if (ENCYCLOPEDIA.test(domain)) return 'encyclopedia';
  if (AUTHORITY.test(domain)) return 'authority';
  return null;
}

export interface SourceGroup {
  kind: SourceKind | 'own' | 'competitor' | null;
  /** Citations: one per answer and domain. */
  cited: number;
  share: number;
  domains: { domain: string; cited: number }[];
}

/** Where the citations go, by kind of site, largest first; unsorted domains come last. */
export function sourceGroupsOf(s: VisibilitySnapshot): SourceGroup[] {
  const groups = new Map<SourceGroup['kind'], SourceGroup>();
  const cited = s.domains.filter((d) => d.cited > 0);
  const total = cited.reduce((a, d) => a + d.cited, 0);
  for (const d of cited) {
    const kind = sourceKindOf(s, d.domain);
    const group = groups.get(kind) ?? { kind, cited: 0, share: 0, domains: [] };
    group.cited += d.cited;
    group.domains.push({ domain: d.domain, cited: d.cited });
    groups.set(kind, group);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, share: Math.round((g.cited / total) * 100) }))
    .sort((a, b) => Number(a.kind === null) - Number(b.kind === null) || b.cited - a.cited);
}

/** German names of the kinds of source; reports and the UI share them. */
export const SOURCE_KIND_LABELS: Record<SourceKind | 'own' | 'competitor', string> = {
  own: 'Eigene Seiten',
  competitor: 'Mitbewerber',
  authority: 'Behörden',
  science: 'Wissenschaft und Forschung',
  media: 'Medien',
  encyclopedia: 'Enzyklopädien',
  association: 'Verbände und Organisationen',
  company: 'Unternehmen',
  directory: 'Verzeichnisse und Portale',
  community: 'Foren und soziale Medien',
  other: 'Sonstige',
};
export const sourceKindLabel = (kind: SourceGroup['kind']): string => (kind ? SOURCE_KIND_LABELS[kind] : 'Nicht eingeordnet');

export interface Claim {
  id: string;
  promptId: string;
  question: string;
  run: number;
  text: string;
  review: ClaimReview;
}

/** Every statement about the brand the judge pulled from the answers, with its review. */
export function claimsOf(s: VisibilitySnapshot): Claim[] {
  const claims: Claim[] = [];
  const seen = new Set<string>();
  for (const p of s.prompts) {
    for (const a of [...p.answers, ...(p.recall?.answers ?? [])]) {
      (a.claims ?? []).forEach((text) => {
        // The same sentence in several answers is one thing to check, and its
        // review belongs to the sentence: it holds when a wave adds answers.
        const key = text.toLowerCase().replace(/\s+/g, ' ').trim();
        // Only what names the brand: runs stored before that rule hold statements about others too.
        if (seen.has(key) || firstMention(text, s.brand) < 0) return;
        seen.add(key);
        let hash = 5381;
        for (let i = 0; i < key.length; i++) hash = ((hash * 33) ^ key.charCodeAt(i)) >>> 0;
        const id = `c${hash.toString(36)}`;
        claims.push({ id, promptId: p.id, question: p.text, run: a.run, text, review: s.claimReviews?.[id] ?? { verdict: 'open' } });
      });
    }
  }
  return claims;
}

/** Reads an answer copied from the app with the same text search as the run. */
export function evaluateAppCheck(s: VisibilitySnapshot, input: { promptId: string; app: string; text: string; checkedAt: string }): AppCheck {
  const mentioned = [s.brand, ...s.competitors].filter((b) => firstMention(input.text, b) >= 0).map((b) => b.name);
  return { ...input, mentioned, brandMentioned: mentioned.includes(s.brand.name) };
}

/** In how many spot checks the app agreed with what the API mostly answered. */
export function appAgreement(s: VisibilitySnapshot): { checked: number; agree: number } {
  let checked = 0;
  let agree = 0;
  for (const check of s.appChecks ?? []) {
    const prompt = s.prompts.find((p) => p.id === check.promptId);
    if (!prompt || prompt.answered === 0) continue;
    checked++;
    if (check.brandMentioned === prompt.mentioned * 2 >= prompt.answered) agree++;
  }
  return { checked, agree };
}

export function parseVisibilitySnapshot(json: string, name = 'snapshot'): VisibilitySnapshot {
  let raw: VisibilitySnapshot;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new VisibilityConfigError(`${name}: kein gültiges JSON`);
  }
  if (raw?.format !== VISIBILITY_FORMAT) throw new VisibilityConfigError(`${name}: kein Sichtbarkeits-Lauf (${VISIBILITY_FORMAT})`);
  return raw;
}

/**
 * Pages worth a `geo` analysis: for every prompt where the brand is never
 * named, the pages the assistant cited instead, most cited first.
 */
export function gapPages(snapshot: VisibilitySnapshot, perPrompt = 3): { prompt: PromptResult; pages: SourceRef[] }[] {
  return snapshot.prompts
    .filter((p) => p.answered > 0 && p.mentioned === 0)
    .map((prompt) => {
      const counts = new Map<string, { ref: SourceRef; n: number }>();
      for (const answer of prompt.answers) {
        for (const ref of answer.cited ?? []) {
          if (ownsHost(snapshot.brand, hostOf(ref.url))) continue;
          const hit = counts.get(ref.url) ?? { ref, n: 0 };
          hit.n++;
          counts.set(ref.url, hit);
        }
      }
      const pages = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, perPrompt).map((c) => c.ref);
      return { prompt, pages };
    });
}

/**
 * Cleans a proposal before it reaches the form: the assistant's output is
 * a draft, so anything unusable is dropped instead of failing the whole
 * proposal — invalid domains, a competitor that is the brand itself, a
 * question that names the brand after all.
 */
export function cleanSuggestion(raw: unknown): BrandSuggestion {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const texts = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))];
  const domains = (v: unknown): string[] => [
    ...new Set(
      texts(v).flatMap((d) => {
        try {
          return [normalizeDomain(d)];
        } catch {
          return [];
        }
      })
    ),
  ];
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) throw new VisibilityConfigError('Der Vorschlag enthält keinen Namen');
  const brand: BrandConfig = { name, aliases: texts(obj.aliases).filter((a) => a.toLowerCase() !== name.toLowerCase()), domains: domains(obj.domains) };
  const seen = new Set([name.toLowerCase()]);
  const competitors = (Array.isArray(obj.competitors) ? obj.competitors : []).flatMap((c) => {
    const item = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    const cname = typeof item.name === 'string' ? item.name.trim() : '';
    if (!cname || seen.has(cname.toLowerCase())) return [];
    seen.add(cname.toLowerCase());
    return [{ name: cname, domains: domains(item.domains).filter((d) => !brand.domains!.includes(d)), aliases: texts(item.aliases) }];
  });
  const country = typeof obj.country === 'string' && /^[a-z]{2}$/i.test(obj.country.trim()) ? obj.country.trim().toUpperCase() : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.replace(/\s+/g, ' ').trim().slice(0, 800) : '';
  const audiences = cleanNamed(obj.audiences, 6);
  const topics = cleanNamed(obj.topics, 10);
  return { name, aliases: brand.aliases!, domains: brand.domains!, country, summary, audiences, topics, prompts: cleanQuestions(obj.prompts, brand, audiences), competitors };
}

/**
 * Cleans written questions: none twice, none that names the brand after
 * all, and an audience only when it is one of the agreed ones (in their
 * spelling), so that the report does not split one audience in two.
 */
export function cleanQuestions(raw: unknown, brand: BrandConfig, audiences: Audience[] = []): BrandSuggestion['prompts'] {
  const known = new Map(audiences.map((a) => [a.name.toLowerCase(), a.name]));
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((p) => {
    const item = (typeof p === 'string' ? { text: p } : p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.replace(/[|\n]/g, ' ').trim() : '');
    const text = str(item.text);
    if (!text || seen.has(text) || firstMention(text, brand) !== -1) return [];
    seen.add(text);
    const audience = str(item.audience);
    return [{ text, topic: str(item.topic), source: str(item.source), audience: known.size ? (known.get(audience.toLowerCase()) ?? '') : audience }];
  });
}
