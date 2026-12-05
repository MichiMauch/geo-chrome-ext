import type { GEOAnalysisResult } from '../core';
import type { GeoLabels } from './geo-labels';
import { totalLight } from './geo-traffic-light';
import type { GeoCore, GeoPrevious } from './use-geo-analysis';

export default function GeoScore({
  core,
  result,
  previous,
  labels,
}: {
  core: GeoCore;
  result: GEOAnalysisResult;
  previous?: GeoPrevious;
  labels: GeoLabels;
}) {
  const percentage = (result.totalScore / result.maxTotalScore) * 100;
  const light = totalLight(core, result.totalScore, result.maxTotalScore);
  // The weakest category is where work pays off most; not shown when even
  // that one is solid.
  const weakest = Object.values(result.categories).reduce((min, category) =>
    category.score < min.score ? category : min
  );
  const showFocus = weakest.score < 4 && result.topRecommendations.length > 0;

  return (
    <section className="geo:space-y-3 geo:rounded-lg geo:border geo:border-neutral-200 geo:bg-white geo:p-4">
      <div className="geo:flex geo:items-end geo:justify-between geo:gap-3">
        <div>
          <span className="geo:text-4xl geo:font-bold geo:tabular-nums">
            {result.totalScore.toFixed(1)}
          </span>
          <span className="geo:text-sm geo:text-neutral-400">
            {' '}
            / {result.maxTotalScore}
          </span>
        </div>
        <div className="geo:flex geo:flex-col geo:items-end geo:gap-1">
          <span
            className="geo:rounded-full geo:px-2.5 geo:py-0.5 geo:text-xs geo:font-semibold geo:text-white"
            style={{ backgroundColor: light.color }}
          >
            {light.label}
          </span>
          {result.pageType && result.pageType !== 'other' && (
            <span className="geo:rounded-full geo:bg-neutral-100 geo:px-2 geo:py-0.5 geo:text-[11px] geo:text-neutral-500">
              {core.t(`pagetype_${result.pageType}`)}
            </span>
          )}
        </div>
      </div>
      {previous && (
        <GeoScoreChange
          core={core}
          labels={labels}
          delta={result.totalScore - previous.totalScore}
          previous={previous}
        />
      )}
      <div className="geo:h-2 geo:overflow-hidden geo:rounded-full geo:bg-neutral-200">
        <div
          className="geo:h-full geo:rounded-full geo:transition-[width] geo:duration-500"
          style={{
            width: `${percentage}%`,
            backgroundColor: light.color,
          }}
        />
      </div>
      {showFocus && (
        <p className="geo:rounded-md geo:bg-amber-50 geo:px-3 geo:py-2 geo:text-xs geo:text-amber-900">
          🎯{' '}
          {core.t('ui_biggestLever', {
            cat: weakest.nameKey,
            score: weakest.score.toFixed(1),
          })}
        </p>
      )}
    </section>
  );
}

// "+2.4 since the last change": did the edit help? The earlier score and
// its date sit in the tooltip.
function GeoScoreChange({
  core,
  labels,
  delta,
  previous,
}: {
  core: GeoCore;
  labels: GeoLabels;
  delta: number;
  previous: GeoPrevious;
}) {
  const rounded = Math.round(delta * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '±';
  const color =
    rounded > 0
      ? 'geo:text-green-700'
      : rounded < 0
        ? 'geo:text-red-600'
        : 'geo:text-neutral-500';
  const date = new Date(previous.timestamp).toLocaleString(core.getLang(), {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  return (
    <p
      className={`geo:text-xs geo:font-medium geo:tabular-nums ${color}`}
      title={labels.previousScore
        .replace('{score}', previous.totalScore.toFixed(1))
        .replace('{date}', date)}
    >
      {labels.sinceLastChange.replace(
        '{delta}',
        `${sign}${Math.abs(rounded).toFixed(1)}`
      )}
    </p>
  );
}
