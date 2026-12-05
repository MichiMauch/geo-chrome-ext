import type { ReactNode } from 'react';

import type { AnalysisCategory } from '../core';
import GeoCriterion, {
  criterionStatus,
  type CriterionStatus,
} from './geo-criterion';
import { categoryColor } from './geo-traffic-light';
import type { GeoCore } from './use-geo-analysis';

const STATUS_ORDER: Record<CriterionStatus, number> = {
  fail: 0,
  partial: 1,
  ok: 2,
};

export default function GeoCategoryCard({
  core,
  category,
  children,
}: {
  core: GeoCore;
  category: AnalysisCategory;
  children?: ReactNode;
}) {
  const color = categoryColor(category.score);

  // What needs work comes first; the order within a status stays as analyzed
  const rows = category.details
    .map((detail, index) => ({
      detail,
      index,
      status: criterionStatus(detail),
    }))
    .sort(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.index - b.index
    );
  const counts = { fail: 0, partial: 0, ok: 0 };
  rows.forEach(({ status }) => counts[status]++);
  const summary = (['fail', 'partial', 'ok'] as const)
    .filter((status) => counts[status] > 0)
    .map((status) => core.t(`report_count_${status}`, { n: counts[status] }))
    .join(' · ');

  return (
    <div className="geo:rounded-lg geo:border geo:border-neutral-200 geo:bg-white geo:p-3">
      <div className="geo:mb-2 geo:flex geo:items-start geo:justify-between geo:gap-2">
        {/* nameKey and criterionKey are already translated by geo-core */}
        <div>
          <span className="geo:text-sm geo:font-medium">{category.nameKey}</span>
          <span className="geo:block geo:text-[11px] geo:text-neutral-400">{summary}</span>
        </div>
        <span className="geo:text-sm geo:font-bold geo:tabular-nums" style={{ color }}>
          {category.score.toFixed(1)}/5
        </span>
      </div>
      <div className="geo:mb-2 geo:h-1.5 geo:overflow-hidden geo:rounded-full geo:bg-neutral-200">
        <div
          className="geo:h-full geo:rounded-full"
          style={{
            width: `${(category.score / 5) * 100}%`,
            backgroundColor: color,
          }}
        />
      </div>
      <ul className="geo:text-xs">
        {rows.map(({ detail }) => (
          <GeoCriterion
            key={detail.id ?? detail.criterionKey}
            core={core}
            detail={detail}
          />
        ))}
      </ul>
      {children}
    </div>
  );
}
