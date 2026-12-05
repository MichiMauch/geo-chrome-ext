import type { CrawlerViewData } from '../core';
import type { GeoCore } from './use-geo-analysis';

const STATUS_COLOR = { ok: '#16a34a', partial: '#f59e0b' } as const;

// The rendered page next to the HTML an AI crawler downloads (no cookies,
// no JavaScript).
export default function GeoCrawlerView({
  core,
  view,
}: {
  core: GeoCore;
  view?: CrawlerViewData;
}) {
  if (!view) return null;

  const summary = (suffix = '') => (
    <summary className="geo:cursor-pointer geo:text-xs geo:text-neutral-500 geo:select-none">
      🤖 {core.t('ui_crawlerView')}
      {suffix}
    </summary>
  );

  if (view.status === 'auth-wall') {
    return (
      <details className="geo:mt-2 geo:border-t geo:border-neutral-100 geo:pt-2">
        {summary()}
        <p className="geo:mt-1.5 geo:text-xs geo:text-neutral-500">
          {core.t('ui_crawlerViewAuthWall')}
        </p>
      </details>
    );
  }

  const percent = Math.round(view.coverage * 100);
  const barColor =
    STATUS_COLOR[view.status as keyof typeof STATUS_COLOR] ?? '#dc2626';
  const rows: [string, number, number][] = [
    [core.t('ui_crawlerViewChars'), view.renderedChars, view.rawChars],
    [core.t('ui_crawlerViewHeadings'), view.renderedHeadings, view.rawHeadings],
    [
      core.t('ui_crawlerViewSchema'),
      view.renderedSchemaBlocks,
      view.rawSchemaBlocks,
    ],
  ];

  return (
    <details className="geo:mt-2 geo:border-t geo:border-neutral-100 geo:pt-2">
      {summary(` (${percent}%)`)}
      <div className="geo:mt-1.5 geo:space-y-1 geo:text-xs">
        <div className="geo:h-1.5 geo:overflow-hidden geo:rounded-full geo:bg-neutral-200">
          <div
            className="geo:h-full geo:rounded-full"
            style={{ width: `${percent}%`, backgroundColor: barColor }}
          />
        </div>
        <div className="geo:flex geo:justify-between geo:text-[10px] geo:text-neutral-400">
          <span>{core.t('ui_crawlerViewBrowser')}</span>
          <span>{core.t('ui_crawlerViewCrawler')}</span>
        </div>
        {rows.map(([label, rendered, raw]) => (
          <div
            key={label}
            className="geo:flex geo:items-baseline geo:justify-between geo:gap-2"
          >
            <span className="geo:text-neutral-500">{label}</span>
            <span className="geo:font-mono">
              <span className="geo:text-neutral-600">
                {rendered.toLocaleString()}
              </span>
              <span className="geo:text-neutral-400"> → </span>
              <span
                style={{ color: raw < rendered ? barColor : STATUS_COLOR.ok }}
              >
                {raw.toLocaleString()}
              </span>
            </span>
          </div>
        ))}
        {view.missingHeadings.length > 0 && (
          <div className="geo:pt-1">
            <div className="geo:text-neutral-500">
              {core.t('ui_crawlerViewMissing')}
            </div>
            {view.missingHeadings.map((heading) => (
              <div key={heading} className="geo:truncate geo:text-neutral-600">
                · {heading}
              </div>
            ))}
          </div>
        )}
        <p className="geo:pt-1 geo:text-[10px] geo:text-neutral-400">
          {core.t('ui_crawlerViewNote')}
        </p>
      </div>
    </details>
  );
}
