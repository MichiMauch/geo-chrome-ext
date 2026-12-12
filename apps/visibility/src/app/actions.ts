'use server';

// Everything the interface changes. Each action checks the session itself:
// the proxy is only the first gate.
import { revalidatePath } from 'next/cache';
import { cleanQuestions, cleanSuggestion, configOfSnapshot, DEFAULT_RECALL_RUNS, DEFAULT_RUNS, parseVisibilityConfig, VisibilityConfigError, type Audience, type BrandSuggestion } from '@core/visibility';
import { applyReview, briefFromForm, configFromForm, FormError, queriesOf, RUN_RE, SLUG_RE, slugify } from '@core/visibility-forms';
import { EngineError, questionWriter, researcher } from '@/lib/engine';
import { JobError, recovered, runningFor, startEvidence, startRun } from '@/lib/jobs';
import { draftFor } from '@/lib/assess';
import { currentUser } from '@/lib/session';
import { store } from '@/lib/store';

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

class ActionError extends Error {}

async function guarded<T extends object>(work: (user: { name: string; email: string }) => Promise<T>): Promise<Result<T>> {
  const user = await currentUser();
  if (!user) return { ok: false, error: 'Die Anmeldung ist abgelaufen. Bitte die Seite neu laden.' };
  try {
    await recovered();
    return { ok: true, ...(await work(user)) };
  } catch (err) {
    if (err instanceof ActionError || err instanceof FormError || err instanceof VisibilityConfigError || err instanceof JobError || err instanceof EngineError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: 'Das hat nicht geklappt. Bitte noch einmal versuchen.' };
  }
}

async function brandOf(slug: string) {
  const config = SLUG_RE.test(slug) ? await store().getBrand(slug) : null;
  if (!config) throw new ActionError('Marke nicht gefunden');
  return config;
}

async function runOf(slug: string, id: string) {
  const run = RUN_RE.test(id) ? (await store().listRuns(slug)).find((r) => r.id === id) : undefined;
  if (!run) throw new ActionError('Messung nicht gefunden');
  return run;
}

const count = (value: unknown, fallback: number, min: number, name: string): number => {
  const n = value === undefined ? fallback : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > 20) throw new ActionError(`${name}: ganze Zahl von ${min} bis 20`);
  return n;
};

/** Creates a brand (slug null) or saves its form. */
export async function saveBrand(slug: string | null, body: Record<string, unknown>): Promise<Result<{ slug: string }>> {
  return guarded(async () => {
    if (slug === null) {
      const config = configFromForm(body, null);
      const made = slugify(config.brand.name);
      if (!SLUG_RE.test(made)) throw new ActionError('Der Name braucht mindestens einen Buchstaben oder eine Ziffer.');
      if (!(await store().createBrand(made, config))) throw new ActionError(`Die Marke ${config.brand.name} gibt es schon.`);
      revalidatePath('/');
      return { slug: made };
    }
    await store().saveBrand(slug, configFromForm(body, await brandOf(slug)));
    revalidatePath('/', 'layout');
    return { slug };
  });
}

/** Step one of the interview: Claude researches the brand and proposes audiences, topics and competitors. */
export async function researchBrand(input: string, queries: string): Promise<Result<{ suggestion: BrandSuggestion }>> {
  return guarded(async () => {
    const text = input.trim().slice(0, 200);
    if (!text) throw new ActionError('Marke oder Website fehlt.');
    let raw: unknown;
    const research = researcher();
    try {
      raw = await research(text, queriesOf(queries));
    } catch (err) {
      throw new ActionError(`Die Recherche ist fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { suggestion: cleanSuggestion(raw) };
  });
}

/** Step three: the questions, written for the audiences and topics a person settled. */
export async function writeQuestions(body: Record<string, unknown>): Promise<Result<{ prompts: BrandSuggestion['prompts']; audiences: Audience[] }>> {
  return guarded(async () => {
    const brief = briefFromForm(body);
    const write = questionWriter();
    let raw: unknown;
    try {
      raw = await write(brief);
    } catch (err) {
      throw new ActionError(`Die Fragen konnten nicht geschrieben werden: ${err instanceof Error ? err.message : String(err)}`);
    }
    const prompts = cleanQuestions(raw, { name: brief.name, aliases: brief.aliases, domains: brief.domains }, brief.audiences);
    if (!prompts.length) throw new ActionError('Claude hat keine brauchbaren Fragen geliefert. Bitte noch einmal versuchen.');
    // Only audiences that got a question are kept.
    return { prompts, audiences: brief.audiences.filter((a) => prompts.some((p) => p.audience === a.name)) };
  });
}

/** Starts a run, or with `into` a wave that adds answers to that run. */
export async function beginRun(slug: string, input: { runs?: number; recallRuns?: number; model?: string; into?: string }): Promise<Result<{ jobId: string }>> {
  return guarded(async (user) => {
    const config = await brandOf(slug);
    const who = user.email || user.name;
    if (input.into) {
      const run = await runOf(slug, input.into);
      const base = configOfSnapshot(run.snapshot);
      const wave = { ...base, runs: count(input.runs, DEFAULT_RUNS, 1, 'Antworten mit Websuche'), recallRuns: count(input.recallRuns, base.recallRuns ? DEFAULT_RECALL_RUNS : 0, 0, 'Antworten ohne Websuche') };
      // A wave belongs to its run: same questions, same model, whatever the brand's list says today.
      return { jobId: startRun(slug, wave, run.snapshot.engine.model, who, run).id };
    }
    const next = { ...config, runs: count(input.runs, config.runs, 1, 'Antworten mit Websuche'), recallRuns: count(input.recallRuns, config.recallRuns, 0, 'Antworten ohne Websuche') };
    return { jobId: startRun(slug, next, input.model || undefined, who).id };
  });
}

export async function beginEvidence(slug: string, runId: string): Promise<Result<{ jobId: string }>> {
  return guarded(async (user) => {
    await brandOf(slug);
    return { jobId: startEvidence(slug, await runOf(slug, runId), user.email || user.name).id };
  });
}

export async function saveReview(slug: string, runId: string, body: Record<string, unknown>): Promise<Result> {
  return guarded(async () => {
    await brandOf(slug);
    if (runningFor(slug)) throw new ActionError('Für diese Marke läuft gerade etwas. Bitte danach speichern.');
    const run = await runOf(slug, runId);
    await store().saveRun(slug, run.id, applyReview(run.snapshot, body));
    revalidatePath(`/marken/${slug}`, 'layout');
    return {};
  });
}

/** Puts a name the answers brought up on the list of competitors; it counts from the next run. */
export async function trackCompetitor(slug: string, name: string): Promise<Result> {
  return guarded(async () => {
    const config = await brandOf(slug);
    const clean = name.trim().slice(0, 80);
    if (!clean) throw new ActionError('Name fehlt.');
    if ([config.brand, ...config.competitors].some((b) => b.name.toLowerCase() === clean.toLowerCase())) throw new ActionError(`${clean} steht schon auf der Liste.`);
    await store().saveBrand(slug, parseVisibilityConfig(JSON.stringify({ ...config, competitors: [...config.competitors, { name: clean }] }), 'Eingabe'));
    revalidatePath(`/marken/${slug}`, 'layout');
    return {};
  });
}

/** Has Claude write a proposal for the assessment from the figures of the run. */
export async function draftAssessment(slug: string, runId: string): Promise<Result<{ text: string }>> {
  return guarded(async () => {
    await brandOf(slug);
    const run = await runOf(slug, runId);
    let text: string;
    try {
      text = await draftFor(slug, run.id);
    } catch (err) {
      throw new ActionError(`Der Vorschlag konnte nicht geschrieben werden: ${err instanceof Error ? err.message : String(err)}`);
    }
    revalidatePath(`/marken/${slug}`, 'layout');
    return { text };
  });
}

/** Puts the assessment into the customer report, as a person adopted or wrote it; empty text takes it out. */
export async function saveAssessment(slug: string, runId: string, input: { text: string; author: string }): Promise<Result> {
  return guarded(async () => {
    await brandOf(slug);
    if (runningFor(slug)) throw new ActionError('Für diese Marke läuft gerade etwas. Bitte danach speichern.');
    const run = await runOf(slug, runId);
    const text = String(input.text ?? '').trim().slice(0, 6000);
    const author = String(input.author ?? '').trim().slice(0, 80);
    const snapshot = { ...run.snapshot };
    if (text) snapshot.assessment = { text, ...(author ? { author } : {}), updatedAt: new Date().toISOString() };
    else delete snapshot.assessment;
    await store().saveRun(slug, run.id, snapshot);
    revalidatePath(`/marken/${slug}`, 'layout');
    return {};
  });
}
