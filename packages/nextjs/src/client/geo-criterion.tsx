import type { AnalysisCategory } from '../core';
import { cn } from './cn';
import type { GeoCore } from './use-geo-analysis';

export type CriterionDetail = AnalysisCategory['details'][number];
export type CriterionStatus = 'fail' | 'partial' | 'ok';

const STATUS_ICON: Record<CriterionStatus, string> = {
  fail: '✗',
  partial: '◐',
  ok: '✓',
};

const STATUS_COLOR: Record<CriterionStatus, string> = {
  fail: 'geo:text-red-500',
  partial: 'geo:text-amber-500',
  ok: 'geo:text-green-600',
};

// Same rule as the extension report: a full bar that still fails (e.g. enough
// subheadings, too little text under them) is partial, not green.
export function criterionStatus(detail: CriterionDetail): CriterionStatus {
  if (!detail.progress) return detail.found ? 'ok' : 'fail';
  const percent = (detail.progress.current / detail.progress.target) * 100;
  if (percent >= 100 && detail.found) return 'ok';
  return percent > 0 ? 'partial' : 'fail';
}

function CriterionHead({
  detail,
  status,
  teaser,
}: {
  detail: CriterionDetail;
  status: CriterionStatus;
  teaser?: string;
}) {
  return (
    <>
      <span className={cn('geo:shrink-0 geo:leading-tight', STATUS_COLOR[status])}>
        {STATUS_ICON[status]}
      </span>
      <span className="geo:min-w-0 geo:flex-1">
        <span className="geo:block geo:text-neutral-700">{detail.criterionKey}</span>
        {teaser && (
          <span className="geo:line-clamp-2 geo:block geo:text-[11px] geo:text-neutral-400">
            {teaser}
          </span>
        )}
      </span>
      {detail.value !== undefined && detail.value !== '' && (
        <span className="geo:max-w-[45%] geo:shrink-0 geo:text-right geo:text-[11px] geo:text-neutral-400 geo:tabular-nums">
          {String(detail.value)}
        </span>
      )}
    </>
  );
}

/**
 * One criterion: status, name, value and the first finding as a teaser.
 * A click opens what was found, how to fix it and why it matters.
 */
export default function GeoCriterion({
  core,
  detail,
}: {
  core: GeoCore;
  detail: CriterionDetail;
}) {
  const status = criterionStatus(detail);
  const findings = detail.evidenceText ?? [];

  // Without report texts (not applicable, or nothing to explain) the row
  // stays a plain line, as in the extension report
  if (findings.length === 0) {
    return (
      <li className="geo:flex geo:items-start geo:gap-1.5 geo:py-1">
        <CriterionHead detail={detail} status={status} />
      </li>
    );
  }

  return (
    <li>
      <details className="geo:group">
        <summary className="geo:flex geo:cursor-pointer geo:list-none geo:items-start geo:gap-1.5 geo:rounded geo:py-1 geo:hover:bg-neutral-50 geo:[&::-webkit-details-marker]:hidden">
          <CriterionHead
            detail={detail}
            status={status}
            teaser={detail.teaserText ?? findings[0]}
          />
          <span
            aria-hidden="true"
            className="geo:shrink-0 geo:text-neutral-300 geo:transition-transform geo:group-open:rotate-90"
          >
            ›
          </span>
        </summary>
        <div className="geo:mt-1 geo:mb-2 geo:ml-4 geo:space-y-2 geo:border-l-2 geo:border-neutral-100 geo:pl-3 geo:text-[12px] geo:leading-snug geo:text-neutral-600">
          <div>
            <h5 className="geo:mb-0.5 geo:font-semibold geo:text-neutral-700">
              {core.t('report_found')}
            </h5>
            <ul className="geo:list-disc geo:space-y-0.5 geo:pl-4">
              {findings.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          {detail.fixText && (
            <div className="geo:rounded-md geo:bg-amber-50 geo:px-2 geo:py-1.5 geo:text-amber-900">
              <h5 className="geo:mb-0.5 geo:font-semibold">{core.t('report_fix')}</h5>
              <p>{detail.fixText}</p>
            </div>
          )}
          {detail.whyText && (
            <div>
              <h5 className="geo:mb-0.5 geo:font-semibold geo:text-neutral-700">
                {core.t('report_why')}
              </h5>
              <p>{detail.whyText}</p>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}
