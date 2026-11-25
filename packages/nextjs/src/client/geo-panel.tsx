'use client';

import { useEffect } from 'react';
import { Loader2Icon, RefreshCcwIcon, XIcon } from 'lucide-react';

import GeoCategoryCard from './geo-category-card';
import GeoCrawlerView from './geo-crawler-view';
import GeoHeadingOutline from './geo-heading-outline';
import type { GeoLabels } from './geo-labels';
import GeoRecommendations from './geo-recommendations';
import GeoScore from './geo-score';
import type { GeoState } from './use-geo-analysis';

const CATEGORY_ORDER = [
  'contentClarity',
  'answerability',
  'trustSources',
  'machineReadability',
  'aiCitation',
  'onPageSeo',
] as const;

export default function GeoPanel({
  state,
  labels,
  published,
  onReanalyze,
  onClose,
}: {
  state: GeoState;
  labels: GeoLabels;
  published: boolean;
  onReanalyze: () => void;
  onClose: () => void;
}) {
  const core = state.status === 'idle' ? null : state.core;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Markers belong to the open panel
  useEffect(() => () => core?.clearHighlights(), [core]);

  return (
    <aside
      data-geo-ignore
      data-geo-root
      aria-label={labels.title}
      className="geo:fixed geo:top-0 geo:right-0 geo:bottom-0 geo:z-[60] geo:flex geo:w-full geo:flex-col geo:border-l geo:border-neutral-200 geo:bg-neutral-50 geo:font-sans geo:text-neutral-800 geo:shadow-2xl geo:sm:w-[420px]"
    >
      <header className="geo:flex geo:items-center geo:justify-between geo:gap-2 geo:border-b geo:border-neutral-200 geo:bg-white geo:px-4 geo:py-3">
        <h2 className="geo:text-base geo:font-semibold">{labels.title}</h2>
        <div className="geo:flex geo:items-center geo:gap-1">
          <button
            type="button"
            onClick={onReanalyze}
            disabled={state.status === 'running'}
            aria-label={labels.reanalyze}
            title={labels.reanalyze}
            className="geo:inline-flex geo:size-8 geo:cursor-pointer geo:items-center geo:justify-center geo:rounded-full geo:text-neutral-500 geo:hover:bg-neutral-100 geo:hover:text-neutral-800 geo:disabled:cursor-default geo:disabled:opacity-40"
          >
            <RefreshCcwIcon className="geo:size-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={labels.close}
            title={labels.close}
            className="geo:inline-flex geo:size-8 geo:cursor-pointer geo:items-center geo:justify-center geo:rounded-full geo:text-neutral-500 geo:hover:bg-neutral-100 geo:hover:text-neutral-800"
          >
            <XIcon className="geo:size-5" />
          </button>
        </div>
      </header>

      <div className="geo:flex-1 geo:space-y-4 geo:overflow-y-auto geo:p-4">
        {(state.status === 'idle' || state.status === 'running') && (
          <div className="geo:flex geo:items-center geo:gap-2 geo:py-10 geo:text-sm geo:text-neutral-500">
            <Loader2Icon className="geo:size-4 geo:animate-spin" />
            {core?.t('ui_loading')}
          </div>
        )}

        {state.status === 'error' && (
          <div className="geo:space-y-3 geo:py-10 geo:text-sm">
            <p className="geo:text-red-600">{core?.t('ui_analysisFailed')}</p>
            <button
              type="button"
              onClick={onReanalyze}
              className="geo:cursor-pointer geo:rounded-md geo:bg-neutral-800 geo:px-3 geo:py-1.5 geo:text-white geo:hover:bg-neutral-700"
            >
              {core?.t('ui_retryButton') ?? labels.reanalyze}
            </button>
          </div>
        )}

        {state.status === 'done' && (
          <>
            {!published && (
              <p className="geo:rounded-md geo:bg-sky-50 geo:px-3 geo:py-2 geo:text-xs geo:text-sky-900">
                {labels.draftHint}
              </p>
            )}
            <GeoScore
              core={state.core}
              result={state.result}
              previous={state.previous}
              labels={labels}
            />
            <GeoRecommendations core={state.core} result={state.result} />
            <section className="geo:space-y-2">
              <h3 className="geo:text-sm geo:font-semibold">{labels.categories}</h3>
              {CATEGORY_ORDER.map((key) => (
                <GeoCategoryCard
                  key={key}
                  core={state.core}
                  category={state.result.categories[key]}
                >
                  {key === 'contentClarity' && (
                    <GeoHeadingOutline
                      core={state.core}
                      headings={state.result.headings}
                    />
                  )}
                  {key === 'machineReadability' && (
                    <GeoCrawlerView
                      core={state.core}
                      view={state.result.crawlerView}
                    />
                  )}
                </GeoCategoryCard>
              ))}
            </section>
            <p className="geo:text-xs geo:text-neutral-400">
              {labels.analyzedAt.replace(
                '{date}',
                new Date(state.result.timestamp).toLocaleString(
                  state.core.getLang()
                )
              )}{' '}
              · GEO {state.core.GEO_CORE_VERSION}
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
