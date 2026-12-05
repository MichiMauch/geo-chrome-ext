'use client';

import { useState } from 'react';
import { BotIcon } from 'lucide-react';
import { createPortal } from 'react-dom';

import { GEO_STYLES, GEO_STYLES_ID } from '../styles';
import { cn } from './cn';
import { geoLabels } from './geo-labels';
import GeoPanel from './geo-panel';
import { totalLight } from './geo-traffic-light';
import { useGeoAnalysis, type GeoAnalysisOptions } from './use-geo-analysis';

export type GeoActionProps = GeoAnalysisOptions & {
  /**
   * 'toolbar' (default): round icon button for a dark editor toolbar.
   * 'floating': labelled button fixed at the bottom right, for sites
   * without a toolbar.
   */
  variant?: 'toolbar' | 'floating';
};

/**
 * Button with a traffic light for the page's AI visibility. The analysis
 * runs in the background; a click opens the detailed result.
 */
export default function GeoAction(props: GeoActionProps) {
  const { state, reanalyze } = useGeoAnalysis(props);
  const [open, setOpen] = useState(false);
  const labels = geoLabels(props.editorLocale);

  const core = state.status === 'idle' ? null : state.core;
  const light =
    state.status === 'done'
      ? totalLight(state.core, state.result.totalScore, state.result.maxTotalScore)
      : null;
  const status =
    state.status === 'done'
      ? `${state.result.totalScore.toFixed(1)}/30 · ${light?.label}`
      : state.status === 'error'
        ? core?.t('ui_analysisFailed')
        : core?.t('ui_loading');

  const floating = props.variant === 'floating';
  // Traffic light: pulsing while the analysis runs, grey without a result
  const dot = (position: string) => (
    <span
      aria-hidden="true"
      className={cn(
        'geo:size-2.5 geo:shrink-0 geo:rounded-full geo:ring-2',
        position,
        state.status === 'running' && 'geo:animate-pulse geo:bg-neutral-400',
        state.status === 'idle' && 'geo:bg-neutral-500',
        state.status === 'error' && 'geo:bg-neutral-500'
      )}
      style={light ? { backgroundColor: light.color } : {}}
    />
  );

  return (
    <>
      {/* Prebuilt, geo:-prefixed styles; React hoists them into <head> once */}
      <style href={GEO_STYLES_ID} precedence="default">
        {GEO_STYLES}
      </style>
      {floating ? (
        <button
          type="button"
          data-geo-root
          data-geo-ignore
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={[labels.title, status].filter(Boolean).join(': ')}
          className="geo:fixed geo:right-4 geo:bottom-4 geo:z-[59] geo:inline-flex geo:h-10 geo:cursor-pointer geo:items-center geo:gap-2 geo:rounded-full geo:bg-neutral-900 geo:py-0 geo:pr-4 geo:pl-3 geo:font-sans geo:text-sm geo:font-medium geo:text-white geo:shadow-lg geo:hover:bg-neutral-700"
        >
          <BotIcon size={18} aria-hidden="true" />
          <span>GEO</span>
          {state.status === 'done' && (
            <span className="geo:tabular-nums">{state.result.totalScore.toFixed(1)}</span>
          )}
          {dot('geo:ring-neutral-900')}
        </button>
      ) : (
        <button
          type="button"
          data-geo-root
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label={[labels.title, status].filter(Boolean).join(': ')}
          className="geo:relative geo:inline-flex geo:h-8 geo:w-8 geo:cursor-pointer geo:items-center geo:justify-center geo:rounded-full geo:text-white geo:hover:bg-neutral-700"
        >
          <BotIcon size={20} aria-hidden="true" />
          {dot('geo:absolute geo:top-0.5 geo:right-0.5 geo:ring-neutral-800')}
        </button>
      )}
      {open &&
        createPortal(
          <GeoPanel
            state={state}
            labels={labels}
            published={props.published ?? true}
            onReanalyze={reanalyze}
            onClose={() => setOpen(false)}
          />,
          document.body
        )}
    </>
  );
}
