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

export type GeoActionProps = GeoAnalysisOptions;

/**
 * Smart-action button with a traffic light for the page's AI visibility.
 * The analysis runs in the background; a click opens the detailed result.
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

  return (
    <>
      {/* Prebuilt, geo:-prefixed styles; React hoists them into <head> once */}
      <style href={GEO_STYLES_ID} precedence="default">
        {GEO_STYLES}
      </style>
      <button
        type="button"
        data-geo-root
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={[labels.title, status].filter(Boolean).join(': ')}
        className="geo:relative geo:inline-flex geo:h-8 geo:w-8 geo:cursor-pointer geo:items-center geo:justify-center geo:rounded-full geo:text-white geo:hover:bg-neutral-700"
      >
        <BotIcon size={20} aria-hidden="true" />
        <span
          aria-hidden="true"
          className={cn(
            'geo:absolute geo:top-0.5 geo:right-0.5 geo:size-2.5 geo:rounded-full geo:ring-2 geo:ring-neutral-800',
            state.status === 'running' && 'geo:animate-pulse geo:bg-neutral-400',
            state.status === 'idle' && 'geo:bg-neutral-500',
            state.status === 'error' && 'geo:bg-neutral-500'
          )}
          style={light ? { backgroundColor: light.color } : {}}
        />
      </button>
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
