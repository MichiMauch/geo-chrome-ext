// The way from a brand to its result: four steps, one after the other. A
// brand (with the run shown) is at exactly one of them, and the pages lead
// there: the result is shown once the steps before it are done.
import { redirect } from 'next/navigation';
import { daysOf, type VisibilityConfig, type VisibilitySnapshot } from '@core/visibility';
import { evidenceAvailable } from './evidence';
import type { StoredRun } from './store';

export type Stage = 'setup' | 'measure' | 'review' | 'result';

export const STEPS: { id: Stage; path: string; label: string }[] = [
  { id: 'setup', path: '/einstellungen', label: 'Einrichten' },
  { id: 'measure', path: '/messen', label: 'Messen' },
  { id: 'review', path: '/pruefen', label: 'Kontrollieren' },
  { id: 'result', path: '', label: 'Ergebnis' },
];

/** Where the brand stands with this run. */
export function stageOf(config: VisibilityConfig, s: VisibilitySnapshot | null, busy = false): Stage {
  if (!config.prompts.length) return 'setup';
  if (!s || busy) return 'measure';
  if (!s.evidence?.pages && evidenceAvailable()) return 'measure';
  if (!s.reviewedAt) return 'review';
  return 'result';
}

/** Sends a result page to the step that has to come first. */
export function requireResult(slug: string, config: VisibilityConfig, current: StoredRun | null, busy: boolean): asserts current is StoredRun {
  const stage = stageOf(config, current?.snapshot ?? null, busy);
  if (stage === 'result' && current) return;
  const step = STEPS.find((x) => x.id === stage)!;
  redirect(`/marken/${slug}${step.path}${current ? `?run=${encodeURIComponent(current.id)}` : ''}`);
}

/** The one thing that would make a finished run hold up better: answers from a second day. */
export function waveAdvice(s: VisibilitySnapshot): { text: string; today: boolean } | null {
  const days = daysOf(s);
  if (days.length >= 2) return null;
  const today = days[0] === new Date().toISOString().slice(0, 10);
  return {
    today,
    text: today
      ? 'Alle Antworten stammen von heute und stützen sich auf dieselben Suchergebnisse. Belastbarer wird das Ergebnis mit einer zweiten Welle an einem anderen Tag, frühestens morgen.'
      : 'Alle Antworten stammen vom selben Tag und stützen sich auf dieselben Suchergebnisse. Belastbarer wird das Ergebnis mit einer zweiten Welle.',
  };
}
