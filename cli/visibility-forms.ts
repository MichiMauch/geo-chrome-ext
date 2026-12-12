// What a person enters in an interface for the visibility runs, turned into
// the config and the run: the brand form, the interview, the review page.
// Pure functions, shared by the local interface (cli/visibility-ui.ts) and
// the app (apps/visibility).
import {
  claimsOf,
  cleanNamed,
  evaluateAppCheck,
  MENTION_KINDS,
  normalizeDomain,
  parseVisibilityConfig,
  rebuildSnapshot,
  type AppCheck,
  type ClaimReview,
  type MentionKind,
  type QuestionBrief,
  type VisibilityConfig,
  type VisibilitySnapshot,
} from './visibility';

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
export const RUN_RE = /^[0-9A-Za-z-]{1,40}$/;

/** What an input can be rejected for; the message is meant for the person. */
export class FormError extends Error {}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Builds a config from the form; prompts keep their id when the text is unchanged. */
export function configFromForm(body: Record<string, unknown>, previous: VisibilityConfig | null): VisibilityConfig {
  const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const items = (Array.isArray(body.prompts) ? body.prompts : [])
    .map((p) => {
      const o = (typeof p === 'string' ? { text: p } : p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      return { text: str(o.text), topic: str(o.topic), source: str(o.source), audience: str(o.audience) };
    })
    .filter((p) => p.text);
  const used = new Set<string>();
  const known = new Map((previous?.prompts ?? []).map((p) => [p.text, p.id]));
  const taken = new Set((previous?.prompts ?? []).map((p) => p.id));
  let counter = 0;
  const seenText = new Set<string>();
  const prompts = items
    .filter((p) => !seenText.has(p.text) && Boolean(seenText.add(p.text)))
    .map(({ text, topic, source, audience }) => {
      let id = known.get(text);
      if (!id || used.has(id)) {
        do id = `p${++counter}`;
        while (taken.has(id) || used.has(id));
      }
      used.add(id);
      return { id, text, ...(topic ? { topic } : {}), ...(source ? { source } : {}), ...(audience ? { audience } : {}) };
    });
  const country = typeof body.country === 'string' && body.country.trim() ? body.country.trim() : undefined;
  return parseVisibilityConfig(
    JSON.stringify({
      brand: { name: body.name, aliases: body.aliases, domains: body.domains },
      competitors: body.competitors ?? [],
      prompts,
      audiences: body.audiences ?? [],
      runs: body.runs,
      ...(body.recallRuns === undefined ? {} : { recallRuns: body.recallRuns }),
      ...(country ? { country } : {}),
    }),
    'Eingabe'
  );
}

/** Search queries from a pasted list or a Search Console export: header and numbers go. */
export function queriesOf(value: unknown): string[] {
  return [
    ...new Set(
      (typeof value === 'string' ? value : '')
        .split('\n')
        .map((line) => line.split(/\t|,(?=\s*\d)|;/)[0].replace(/^"|"$/g, '').trim())
        .filter((q) => q.length > 2 && q.length <= 120 && !/^(top queries|query|suchanfrage|häufigste suchanfragen)/i.test(q) && /\p{L}/u.test(q))
    ),
  ].slice(0, 60);
}

/** Step three of the interview: what a person settled, as the brief for the question writer. */
export function briefFromForm(body: Record<string, unknown>): QuestionBrief {
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const strings = (value: unknown) =>
    Array.isArray(value)
      ? value
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];
  const name = text(body.name, 120);
  if (!name) throw new FormError('Der Name der Marke fehlt');
  const audiences = cleanNamed(body.audiences, 6);
  const topics = cleanNamed(body.topics, 10);
  if (!audiences.length || !topics.length) throw new FormError('Mindestens eine Zielgruppe und ein Thema wählen');
  const domains = strings(body.domains).flatMap((d) => {
    try {
      return [normalizeDomain(d)];
    } catch {
      return [];
    }
  });
  const country = /^[a-z]{2}$/i.test(text(body.country, 2)) ? text(body.country, 2).toUpperCase() : '';
  return { name, aliases: strings(body.aliases), domains, country, summary: text(body.summary, 800), audiences, topics, queries: queriesOf(body.queries) };
}

/** Up to five questions for the spot check in the app, spread over the list. */
export function samplePrompts(s: VisibilitySnapshot): VisibilitySnapshot['prompts'] {
  const answered = s.prompts.filter((p) => p.answered > 0);
  const step = Math.max(1, Math.ceil(answered.length / 5));
  const picked = answered.filter((_, i) => i % step === 0).slice(0, 5);
  // A question already checked stays on the page, wherever it sits in the list.
  for (const check of s.appChecks ?? []) {
    const prompt = answered.find((p) => p.id === check.promptId);
    if (prompt && !picked.includes(prompt)) picked.push(prompt);
  }
  return picked;
}

/** What a person entered on the review page, folded into the run. */
export function applyReview(before: VisibilitySnapshot, body: Record<string, unknown>): VisibilitySnapshot {
  const str = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : []);
  const s: VisibilitySnapshot = structuredClone(before);
  const now = new Date().toISOString();

  const text = str(body.assessment, 6000);
  if (text) s.assessment = { text, ...(str(body.author, 80) ? { author: str(body.author, 80) } : {}), updatedAt: text === before.assessment?.text ? before.assessment.updatedAt : now };
  else delete s.assessment;
  if (body.finish === true) s.reviewedAt = now;

  const known = new Set(claimsOf(s).map((c) => c.id));
  const reviews: Record<string, ClaimReview> = {};
  for (const item of list(body.claims)) {
    const id = str(item.id, 120);
    const verdict = item.verdict === 'true' || item.verdict === 'false' ? item.verdict : 'open';
    const note = str(item.note, 400);
    if (known.has(id) && (verdict !== 'open' || note)) reviews[id] = { verdict, ...(note ? { note } : {}) };
  }
  s.claimReviews = reviews;

  for (const item of list(body.kinds)) {
    const answer = s.prompts.find((p) => p.id === item.promptId)?.answers.find((a) => a.run === item.run);
    if (!answer || answer.error || answer.brandRank == null) continue;
    if (item.kind === 'none') {
      // Not the brand after all: the answer no longer counts as a mention.
      answer.mentioned = (answer.mentioned ?? []).filter((name) => name !== s.brand.name);
      answer.brandRank = null;
      answer.brandKind = null;
      delete answer.kinds?.[s.brand.name];
      answer.claims = [];
      answer.kindReviewed = true;
    } else if (MENTION_KINDS.includes(item.kind as MentionKind)) {
      const kind = item.kind as MentionKind;
      if (kind !== answer.brandKind || item.reviewed === true) answer.kindReviewed = true;
      else delete answer.kindReviewed;
      answer.brandKind = kind;
      answer.kinds = { ...answer.kinds, [s.brand.name]: kind };
    }
  }

  const app = str(body.app, 60) || 'App';
  const listed = list(body.appChecks);
  const touched = new Set(listed.map((item) => item.promptId));
  const checks: AppCheck[] = (s.appChecks ?? []).filter((c) => !touched.has(c.promptId));
  for (const item of listed) {
    const answer = str(item.text, 40_000);
    const prompt = s.prompts.find((p) => p.id === item.promptId);
    if (!answer || !prompt) continue;
    const old = before.appChecks?.find((c) => c.promptId === prompt.id);
    checks.push(evaluateAppCheck(s, { promptId: prompt.id, app, text: answer, checkedAt: old?.text === answer ? old.checkedAt : now }));
  }
  if (checks.length) s.appChecks = checks;
  else delete s.appChecks;
  return rebuildSnapshot(s);
}
