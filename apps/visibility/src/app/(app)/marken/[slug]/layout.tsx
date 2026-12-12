import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BrandNav, JobPanel, RunBar, RunProvider } from '@/components/run-controls';
import { defaultModel, models } from '@/lib/engine';
import { formatDateTime, modelName } from '@/lib/format';
import { loadBrand } from '@/lib/load';
import { stepsOf } from '@/lib/progress';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { config } = await loadBrand((await params).slug);
  return { title: config.brand.name };
}

export default async function BrandLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug, config, runs, job } = await loadBrand((await params).slug);
  const options = runs.map((r) => ({
    id: r.id,
    label: `${formatDateTime(r.snapshot.createdAt)} · ${modelName(r.snapshot.engine.model)} · ${r.snapshot.summary.answers} Antworten${r.snapshot.label ? ` · ${r.snapshot.label}` : ''}`,
  }));
  // The state of the steps for every run, so that the navigation follows the chosen one.
  const latest = runs.at(-1)?.id ?? '';
  const progress = Object.fromEntries(runs.length ? runs.map((r) => [r.id, stepsOf(config, r.snapshot)]) : [['', stepsOf(config, null)]]);
  const initialJob = job ? { id: job.id, kind: job.kind, unit: job.unit, total: job.total, done: job.done, last: job.last, status: job.status } : null;
  return (
    <RunProvider slug={slug} promptCount={config.prompts.length} defaults={{ runs: config.runs, recallRuns: config.recallRuns }} models={models} defaultModel={defaultModel} initialJob={initialJob}>
      <div className="mb-7 border-b border-line">
        <p className="text-sm">
          <Link href="/">Marken</Link>
        </p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h1 className="text-2xl font-bold">{config.brand.name}</h1>
            <p className="text-sm text-quiet">{[config.brand.domains?.join(', ') || 'ohne Domain', `${config.prompts.length} Fragen`, `${config.competitors.length} Mitbewerber`, config.country ? `Suche aus ${config.country}` : null].filter(Boolean).join(' · ')}</p>
          </div>
          <RunBar runs={options} />
        </div>
        <div className="mt-5">
          <BrandNav slug={slug} progress={progress} latest={latest} />
        </div>
      </div>
      <JobPanel />
      {children}
    </RunProvider>
  );
}
