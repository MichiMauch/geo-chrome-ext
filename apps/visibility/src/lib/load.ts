import 'server-only';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { SLUG_RE } from '@core/visibility-forms';
import { recovered, runningFor } from './jobs';
import { store, type StoredRun } from './store';

/** A brand with its runs, read once per request. */
export const loadBrand = cache(async (slug: string) => {
  if (!SLUG_RE.test(slug)) notFound();
  await recovered();
  const config = await store().getBrand(slug);
  if (!config) notFound();
  const runs = await store().listRuns(slug);
  return { slug, config, runs, job: runningFor(slug) ?? null };
});

/** The run a page shows: the one named in the address, otherwise the latest. */
export function pickRun(runs: StoredRun[], id: string | string[] | undefined): { current: StoredRun | null; previous: StoredRun | null } {
  const wanted = typeof id === 'string' ? id : undefined;
  const index = wanted ? runs.findIndex((r) => r.id === wanted) : -1;
  const at = index >= 0 ? index : runs.length - 1;
  return { current: runs[at] ?? null, previous: at > 0 ? runs[at - 1] : null };
}
