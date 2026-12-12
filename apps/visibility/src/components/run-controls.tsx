'use client';

// The run a brand's pages show, the buttons that start paid work, and the
// progress of whatever is running. One provider per brand, so that any tab
// can start a job and every tab sees it.
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { beginEvidence, beginRun } from '@/app/actions';
import { Dialog } from './dialog';
import { CheckIcon, ChevronIcon, PlusIcon } from './icons';

import { useToast } from './toast';

export interface RunOption {
  id: string;
  label: string;
}

interface Job {
  id: string;
  kind: 'run' | 'wave' | 'evidence';
  unit: string;
  total: number;
  done: number;
  last: string;
  status: 'running' | 'done' | 'error';
  error?: string;
  runId?: string;
}

interface Controls {
  busy: boolean;
  job: Job | null;
  openRun: (into?: string) => void;
  startEvidence: (runId: string) => void;
}

const Context = createContext<Controls>({ busy: false, job: null, openRun: () => undefined, startEvidence: () => undefined });
export const useRunControls = () => useContext(Context);

const KIND = { run: 'Messung', wave: 'Welle', evidence: 'Seitenanalyse' } as const;

export function RunProvider({
  slug,
  promptCount,
  defaults,
  models,
  defaultModel,
  initialJob,
  children,
}: {
  slug: string;
  promptCount: number;
  defaults: { runs: number; recallRuns: number };
  models: { id: string; label: string }[];
  defaultModel: string;
  initialJob: Job | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const toast = useToast();
  const [job, setJob] = useState<Job | null>(initialJob);
  const [dialog, setDialog] = useState<{ into?: string } | null>(null);
  const [runs, setRuns] = useState(defaults.runs);
  const [recallRuns, setRecallRuns] = useState(defaults.recallRuns);
  const [model, setModel] = useState(defaultModel);
  const [pending, setPending] = useState(false);
  const following = useRef<string | null>(null);

  const follow = useCallback(
    (id: string) => {
      if (following.current === id) return;
      following.current = id;
      const tick = async () => {
        if (following.current !== id) return;
        try {
          const res = await fetch(`/api/jobs/${id}`, { cache: 'no-store' });
          if (res.status === 404) {
            // The server restarted: what the job had collected was saved as a run.
            following.current = null;
            setJob(null);
            toast('Der Server wurde neu gestartet. Was bis dahin beantwortet war, ist gespeichert.', true);
            router.refresh();
            return;
          }
          if (res.ok) {
            const state = (await res.json()) as Job;
            setJob(state);
            if (state.status === 'done') {
              following.current = null;
              toast(state.kind === 'wave' ? 'Welle abgeschlossen.' : 'Messung abgeschlossen.');
              setJob(null);
              if (state.runId) router.push(`/marken/${slug}/messen?run=${encodeURIComponent(state.runId)}`);
              router.refresh();
              return;
            }
            if (state.status === 'error') {
              following.current = null;
              setJob(null);
              toast(state.error ?? 'Der Auftrag ist fehlgeschlagen.', true);
              router.refresh();
              return;
            }
          }
        } catch {
          // A dropped request is retried with the next tick.
        }
        setTimeout(tick, 1500);
      };
      void tick();
    },
    [router, toast, slug]
  );

  useEffect(() => {
    if (initialJob?.status === 'running') follow(initialJob.id);
    return () => {
      following.current = null;
    };
  }, [initialJob, follow]);

  const openRun = useCallback(
    (into?: string) => {
      setRuns(into ? 5 : defaults.runs);
      setRecallRuns(into ? Math.min(defaults.recallRuns, 3) : defaults.recallRuns);
      setDialog({ into });
    },
    [defaults.runs, defaults.recallRuns]
  );

  const startEvidence = useCallback(
    async (runId: string) => {
      const result = await beginEvidence(slug, runId);
      if (!result.ok) return toast(result.error, true);
      setJob({ id: result.jobId, kind: 'evidence', unit: 'Seiten', total: 0, done: 0, last: '', status: 'running' });
      follow(result.jobId);
    },
    [slug, toast, follow]
  );

  const confirm = async () => {
    if (!dialog) return;
    setPending(true);
    const result = await beginRun(slug, { runs, recallRuns, ...(dialog.into ? { into: dialog.into } : { model }) });
    setPending(false);
    if (!result.ok) return toast(result.error, true);
    setDialog(null);
    setJob({ id: result.jobId, kind: dialog.into ? 'wave' : 'run', unit: 'Antworten', total: promptCount * (runs + recallRuns), done: 0, last: '', status: 'running' });
    follow(result.jobId);
  };

  const requests = promptCount * (runs + recallRuns);
  const valid = Number.isInteger(runs) && runs >= 1 && runs <= 20 && Number.isInteger(recallRuns) && recallRuns >= 0 && recallRuns <= 20;
  const busy = job?.status === 'running';

  return (
    <Context.Provider value={{ busy: Boolean(busy), job, openRun, startEvidence }}>
      {children}
      <Dialog open={dialog !== null} onClose={() => setDialog(null)} title={dialog?.into ? 'Welle hinzufügen' : 'Messung starten'}>
        <p className="mt-2 text-ink-2">
          {dialog?.into
            ? 'Eine Welle stellt dieselben Fragen noch einmal und fügt die Antworten dem gewählten Lauf an, mit demselben Modell. Am meisten bringt sie an einem anderen Tag: Antworten eines Tages stützen sich auf dieselben Suchergebnisse.'
            : 'Jede Frage wird dem gewählten Assistenten mehrmals gestellt, mit Websuche und ohne. Antworten schwanken, darum zählt der Anteil über mehrere Antworten.'}
        </p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="run-runs">
              Mit Websuche
            </label>
            <input id="run-runs" className="input num" type="number" min={1} max={20} value={Number.isNaN(runs) ? '' : runs} onChange={(e) => setRuns(e.target.valueAsNumber)} />
            <p className="help mt-1">Antworten pro Frage, so wie in der App gefragt wird.</p>
          </div>
          <div>
            <label className="label" htmlFor="run-recall">
              Ohne Websuche
            </label>
            <input id="run-recall" className="input num" type="number" min={0} max={20} value={Number.isNaN(recallRuns) ? '' : recallRuns} onChange={(e) => setRecallRuns(e.target.valueAsNumber)} />
            <p className="help mt-1">Antworten pro Frage aus dem Wissen des Modells. 0 schaltet es aus.</p>
          </div>
        </div>
        {!dialog?.into && (
          <div className="mt-4">
            <label className="label" htmlFor="run-model">
              Modell
            </label>
            <select id="run-model" className="input" value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <p className="help mt-1">Läufe lassen sich nur vergleichen, wenn sie mit demselben Modell gemessen wurden.</p>
          </div>
        )}
        <p className="mt-5 rounded-(--radius-control) bg-warn-wash px-3.5 py-3 text-sm text-ink">
          {valid ? (
            <>
              Das sind <strong className="num">{requests} bezahlte Anfragen</strong> für {promptCount} Fragen, dazu je eine kurze für die Einstufung. Rechne mit rund {Math.max(1, Math.round((requests * 30) / 3 / 60))} Minuten.
            </>
          ) : (
            'Bitte ganze Zahlen eingeben: 1 bis 20 mit Websuche, 0 bis 20 ohne.'
          )}
        </p>
        <div className="mt-6 flex justify-end gap-2.5">
          <button type="button" className="btn" onClick={() => setDialog(null)}>
            Abbrechen
          </button>
          <button type="button" className="btn btn-primary" disabled={!valid || pending} onClick={confirm}>
            {pending ? 'Wird gestartet …' : dialog?.into ? 'Welle starten' : 'Messung starten'}
          </button>
        </div>
      </Dialog>
    </Context.Provider>
  );
}

/** What is running for this brand, with its progress. */
export function JobPanel() {
  const { busy, job } = useRunControls();
  if (!busy || !job) return null;
  return (
    <div className="panel mb-6 p-5" role="status" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          {KIND[job.kind]} läuft
          <span className="num ml-2 font-normal text-quiet">{job.total ? `${job.done} von ${job.total} ${job.unit}` : 'wird vorbereitet'}</span>
        </p>
        <p className="help">Du kannst die Seite verlassen; der Auftrag läuft auf dem Server weiter.</p>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-sunk">
        <div className="h-full rounded-full bg-teal-deep transition-[width] duration-500" style={{ width: `${job.total ? (job.done / job.total) * 100 : 2}%` }} />
      </div>
      <p className="help mt-2 truncate">{job.last || ' '}</p>
    </div>
  );
}

/** Which run the brand's pages show. */
export function RunBar(props: { runs: RunOption[] }) {
  // Until the address is known on the client, the latest run stands in: same size, no jump.
  return (
    <Suspense fallback={<RunBarView {...props} run={null} />}>
      <RunBarFromAddress {...props} />
    </Suspense>
  );
}

function RunBarFromAddress(props: { runs: RunOption[] }) {
  return <RunBarView {...props} run={useSearchParams().get('run')} />;
}

function RunBarView({ runs, run }: { runs: RunOption[]; run: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const current = runs.find((r) => r.id === run)?.id ?? runs.at(-1)?.id;
  if (!current || runs.length < 2) return null;
  return (
    <div>
      <label className="label" htmlFor="run-pick">
        Angezeigter Lauf
      </label>
      <select id="run-pick" className="input w-full min-w-0 sm:w-auto sm:max-w-full" value={current} onChange={(e) => router.push(`${pathname}?run=${encodeURIComponent(e.target.value)}`)}>
        {[...runs].reverse().map((r) => (
          <option key={r.id} value={r.id}>
            {r.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const STEPS = [
  { id: 'setup', path: '/einstellungen', label: 'Einrichten' },
  { id: 'measure', path: '/messen', label: 'Messen' },
  { id: 'review', path: '/pruefen', label: 'Kontrollieren' },
  { id: 'result', path: '', label: 'Ergebnis' },
] as const;

const RESULTS = [
  ['', 'Übersicht'],
  ['/fragen', 'Antworten'],
  ['/quellen', 'Quellen'],
  ['/massnahmen', 'Massnahmen'],
] as const;

type Stages = Record<string, string>;

/** The brand's navigation: four steps in their order. A step opens once the one before it is done; the result has its pages. */
export function BrandNav(props: { slug: string; stages: Stages; latest: string }) {
  return (
    <Suspense fallback={<BrandNavView {...props} run={null} />}>
      <BrandNavFromAddress {...props} />
    </Suspense>
  );
}

function BrandNavFromAddress(props: { slug: string; stages: Stages; latest: string }) {
  return <BrandNavView {...props} run={useSearchParams().get('run')} />;
}

function BrandNavView({ slug, stages, latest, run }: { slug: string; stages: Stages; latest: string; run: string | null }) {
  const pathname = usePathname();
  const { busy } = useRunControls();
  const base = `/marken/${slug}`;
  // While something runs, the brand is at "Messen", whatever the page was rendered with.
  const stage = busy ? 'measure' : (stages[run ?? ''] ?? stages[latest] ?? 'setup');
  const at = STEPS.findIndex((x) => x.id === stage);
  const to = (path: string) => (run ? `${base}${path}?run=${encodeURIComponent(run)}` : `${base}${path}`);
  const onResult = RESULTS.some(([path]) => pathname === `${base}${path}`);
  return (
    <div className="grid gap-3">
      <nav aria-label="Ablauf" className={onResult && stage === 'result' ? '' : 'pb-5'}>
        <ol className="flex flex-wrap items-center gap-x-1 gap-y-2">
          {STEPS.map((step, i) => {
            const shown = step.id === 'result' ? onResult : pathname === `${base}${step.path}`;
            const done = i < at;
            const locked = i > at;
            const inner = (
              <>
                <span className={`num flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-good text-white' : shown || i === at ? 'bg-teal-deep text-white' : 'bg-sunk text-quiet'}`}>
                  {done ? <CheckIcon width={12} height={12} strokeWidth={2.4} /> : i + 1}
                </span>
                <span className="font-semibold">{step.label}</span>
              </>
            );
            const box = `flex items-center gap-2.5 rounded-(--radius-control) border px-3 py-2 text-sm no-underline transition-colors ${shown ? 'border-teal-deep bg-teal-wash/60 text-ink' : 'border-line bg-surface text-ink'}`;
            return (
              <li key={step.id} className="flex items-center gap-1">
                {i > 0 && <ChevronIcon className="text-line-strong" width={14} height={14} aria-hidden="true" />}
                {locked ? (
                  <span className={`${box} text-quiet opacity-60`} aria-disabled="true" title="Kommt nach dem Schritt davor">
                    {inner}
                  </span>
                ) : (
                  <Link href={to(step.path)} aria-current={shown ? 'step' : undefined} className={`${box} hover:border-line-strong`}>
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      {onResult && stage === 'result' && (
        <nav aria-label="Ergebnis" className="-mb-px flex items-center gap-1 overflow-x-auto">
          {RESULTS.map(([path, label]) => {
            const active = pathname === `${base}${path}`;
            return (
              <Link
                key={path}
                href={to(path)}
                aria-current={active ? 'page' : undefined}
                className={`border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap no-underline transition-colors ${active ? 'border-teal-deep text-ink' : 'border-transparent text-quiet hover:border-line-strong hover:text-ink'}`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}

/** A button that starts the page analysis for a run. */
export function EvidenceButton({ runId, again, primary = false }: { runId: string; again: boolean; primary?: boolean }) {
  const { busy, startEvidence } = useRunControls();
  return (
    <button type="button" className={primary ? 'btn btn-primary' : 'btn btn-small'} disabled={busy} onClick={() => startEvidence(runId)}>
      {again ? 'Neu analysieren' : 'Seiten analysieren'}
    </button>
  );
}

export function WaveButton({ runId }: { runId: string }) {
  const { busy, openRun } = useRunControls();
  return (
    <button type="button" className="btn btn-small" disabled={busy} onClick={() => openRun(runId)}>
      Welle hinzufügen
    </button>
  );
}

export function NewRunButton({ label = 'Messung starten', quiet = false }: { label?: string; quiet?: boolean }) {
  const { busy, openRun } = useRunControls();
  return (
    <button type="button" className={quiet ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={() => openRun()}>
      {!quiet ? null : <PlusIcon />} {label}
    </button>
  );
}

/** Renders its children only while nothing is running for the brand. */
export function WhenIdle({ children, otherwise = null }: { children: ReactNode; otherwise?: ReactNode }) {
  const { busy } = useRunControls();
  return <>{busy ? otherwise : children}</>;
}
