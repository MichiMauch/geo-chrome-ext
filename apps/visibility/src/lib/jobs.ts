// Runs, waves and page checks as jobs of this process. A run takes minutes
// and costs money per answer, so its answers are written to a checkpoint as
// they arrive: after a restart, what was already answered is saved as a run
// (or added to the run the wave belonged to) instead of being lost.
import 'server-only';
import {
  buildVisibilitySnapshot,
  mergeWave,
  runVisibility,
  type AnswerEntry,
  type Ask,
  type Judge,
  type VisibilityConfig,
  type VisibilitySnapshot,
} from '@core/visibility';
import { ANALYZER_VERSION, engineFor } from './engine';
import { draftFor } from './assess';
import { collectEvidenceIsolated, evidenceAvailable } from './evidence';
import { store, type StoredRun } from './store';

export interface JobState {
  id: string;
  slug: string;
  kind: 'run' | 'wave' | 'evidence';
  /** What is counted: Antworten for a run or wave, Seiten for the page check. */
  unit: string;
  total: number;
  done: number;
  last: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  runId?: string;
  startedBy: string;
  startedAt: string;
}

/** What a checkpoint holds: enough to turn the answers so far into a run. */
interface RunCheckpoint {
  kind: 'run' | 'wave';
  config: VisibilityConfig;
  engine: VisibilitySnapshot['engine'];
  into?: string;
  startedBy: string;
  entries: { promptId: string; entry: AnswerEntry }[];
  usage: VisibilitySnapshot['usage'];
}

export class JobError extends Error {}

const MAX_RUNNING = 3;
const globals = globalThis as { __visibilityJobs?: Map<string, JobState>; __visibilityRecovered?: Promise<void> };
const jobs = (globals.__visibilityJobs ??= new Map());

const runIdOf = (createdAt: string) => createdAt.replace(/[:.]/g, '-');

function split(entries: RunCheckpoint['entries']) {
  const answers = new Map<string, AnswerEntry[]>();
  const recall = new Map<string, AnswerEntry[]>();
  for (const { promptId, entry } of entries) {
    const target = entry.recall ? recall : answers;
    target.set(promptId, [...(target.get(promptId) ?? []), entry]);
  }
  return { answers, recall };
}

/** Saves what a job collected, as a new run or into the run of its wave. Returns the run's id. */
async function settleRun(slug: string, data: RunCheckpoint, label?: string): Promise<string | null> {
  if (!data.entries.some((e) => !e.entry.error)) return null;
  const { answers, recall } = split(data.entries);
  if (data.into) {
    const run = (await store().listRuns(slug)).find((r) => r.id === data.into);
    if (!run) return null;
    await store().saveRun(slug, run.id, mergeWave(run.snapshot, { answers, recall, usage: data.usage }));
    return run.id;
  }
  const filled = (map: Map<string, AnswerEntry[]>) => new Map(data.config.prompts.map((p) => [p.id, map.get(p.id) ?? []]));
  const snapshot = buildVisibilitySnapshot({ config: data.config, answers: filled(answers), recall: filled(recall), usage: data.usage, engine: data.engine, analyzerVersion: ANALYZER_VERSION, ...(label ? { label } : {}) });
  const id = runIdOf(snapshot.createdAt);
  await store().saveRun(slug, id, snapshot);
  return id;
}

/** Once per process: jobs a restart cut off become runs with what they had. */
export function recovered(): Promise<void> {
  globals.__visibilityRecovered ??= (async () => {
    try {
      for (const checkpoint of await store().listCheckpoints()) {
        if (jobs.has(checkpoint.id)) continue;
        try {
          await settleRun(checkpoint.slug, checkpoint.data as RunCheckpoint, 'unterbrochen');
        } catch (err) {
          console.error('checkpoint', checkpoint.id, err);
        }
        await store().dropCheckpoint(checkpoint.id);
      }
    } catch (err) {
      console.error('checkpoints', err);
    }
  })();
  return globals.__visibilityRecovered;
}

function begin(slug: string, kind: JobState['kind'], unit: string, total: number, startedBy: string): JobState {
  const running = [...jobs.values()].filter((j) => j.status === 'running');
  if (running.some((j) => j.slug === slug)) throw new JobError('Für diese Marke läuft bereits etwas. Bitte warten, bis es fertig ist.');
  if (running.length >= MAX_RUNNING) throw new JobError(`Es laufen bereits ${MAX_RUNNING} Aufträge. Bitte warten, bis einer fertig ist.`);
  const job: JobState = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, slug, kind, unit, total, done: 0, last: '', status: 'running', startedBy, startedAt: new Date().toISOString() };
  jobs.set(job.id, job);
  // Finished jobs are only needed until the page that followed them has moved on.
  for (const [id, old] of jobs) if (old.status !== 'running' && Date.now() - Date.parse(old.startedAt) > 24 * 3600 * 1000) jobs.delete(id);
  return job;
}

function settle(job: JobState, work: Promise<string>) {
  work
    .then((runId) => {
      job.runId = runId;
      job.status = 'done';
    })
    .catch((err) => {
      console.error('job', job.id, err);
      job.status = 'error';
      job.error = err instanceof Error ? err.message : String(err);
    });
}

/** A new run, or with `into` a wave: the same questions again, added to that run. */
export function startRun(slug: string, config: VisibilityConfig, model: string | undefined, startedBy: string, into?: StoredRun): JobState {
  const made = engineFor(config, model);
  const job = begin(slug, into ? 'wave' : 'run', 'Antworten', config.prompts.length * (config.runs + config.recallRuns), startedBy);
  const data: RunCheckpoint = { kind: job.kind as 'run' | 'wave', config, engine: made.engine, ...(into ? { into: into.id } : {}), startedBy, entries: [], usage: { inputTokens: 0, outputTokens: 0, searches: 0 } };
  // Tokens are counted here as well, so that a checkpoint knows what its answers cost.
  const ask: Ask = async (prompt, mode) => {
    const raw = await made.ask(prompt, mode);
    data.usage.inputTokens += raw.inputTokens;
    data.usage.outputTokens += raw.outputTokens;
    data.usage.searches += raw.searches;
    return raw;
  };
  const judge: Judge = async (input) => {
    const judgement = await made.judge(input);
    data.usage.inputTokens += judgement.inputTokens;
    data.usage.outputTokens += judgement.outputTokens;
    return judgement;
  };
  let writing: Promise<void> = Promise.resolve();
  const checkpoint = () => {
    const copy = { id: job.id, slug, updatedAt: new Date().toISOString(), data: structuredClone(data) };
    writing = writing.then(() => store().putCheckpoint(copy)).catch((err) => console.error('checkpoint', job.id, err));
  };
  settle(
    job,
    runVisibility({
      config,
      ask,
      judge,
      existing: into
        ? (id, mode) => {
            const prompt = into.snapshot.prompts.find((p) => p.id === id);
            return (mode === 'recall' ? prompt?.recall?.answers.length : prompt?.answers.length) ?? 0;
          }
        : undefined,
      onAnswer: (prompt, answer, done) => {
        data.entries.push({ promptId: prompt.id, entry: answer });
        job.done = done;
        job.last = `${prompt.text.slice(0, 70)}${prompt.text.length > 70 ? '…' : ''}: ${answer.error ? 'Fehler' : answer.brandRank != null ? 'genannt' : 'nicht genannt'}`;
        if (done % 5 === 0) checkpoint();
      },
    })
      .then(async () => {
        await writing;
        const runId = await settleRun(slug, data);
        if (!runId) throw new Error(data.entries[0]?.entry.error ?? 'Keine Antwort erhalten');
        // The page analysis belongs to the measurement: it follows a new run by itself.
        // If it fails, the run stands and the analysis can be started by hand.
        if (!into && evidenceAvailable()) {
          try {
            const run = (await store().listRuns(slug)).find((r) => r.id === runId);
            if (run) {
              Object.assign(job, { kind: 'evidence', unit: 'Seiten', total: 0, done: 0, last: '' });
              const evidence = await collectEvidenceIsolated(run.snapshot, (pageUrl, done, total) => {
                job.done = done;
                job.total = total;
                job.last = pageUrl.replace(/^https?:\/\//, '').slice(0, 80);
              });
              const current = (await store().listRuns(slug)).find((r) => r.id === runId) ?? run;
              await store().saveRun(slug, runId, { ...current.snapshot, evidence });
            }
          } catch (err) {
            console.error('evidence after run', job.id, err);
          }
        }
        // Last, the proposal for the assessment, so that it is there when the result opens.
        if (!into) {
          try {
            job.last = 'Einschätzung wird entworfen';
            await draftFor(slug, runId);
          } catch (err) {
            console.error('assessment draft after run', job.id, err);
          }
        }
        return runId;
      })
      .finally(async () => {
        await writing;
        await store().dropCheckpoint(job.id).catch(() => undefined);
      })
  );
  return job;
}

/** The page analysis for a run: the brand's pages next to the pages cited instead. */
export function startEvidence(slug: string, run: StoredRun, startedBy: string): JobState {
  const job = begin(slug, 'evidence', 'Seiten', 0, startedBy);
  settle(
    job,
    collectEvidenceIsolated(run.snapshot, (pageUrl, done, total) => {
      job.done = done;
      job.total = total;
      job.last = pageUrl.replace(/^https?:\/\//, '').slice(0, 80);
    }).then(async (evidence) => {
      // The run may have been reviewed meanwhile: write the evidence into its current state.
      const current = (await store().listRuns(slug)).find((r) => r.id === run.id) ?? run;
      await store().saveRun(slug, run.id, { ...current.snapshot, evidence });
      return run.id;
    })
  );
  return job;
}

export const jobOf = (id: string): JobState | undefined => jobs.get(id);
export const runningFor = (slug: string): JobState | undefined => [...jobs.values()].find((j) => j.slug === slug && j.status === 'running');
