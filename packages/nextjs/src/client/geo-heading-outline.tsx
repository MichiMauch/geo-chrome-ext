import type { HeadingData } from '../core';
import { cn } from './cn';
import type { GeoCore } from './use-geo-analysis';

// H1–H6 like a table of contents; a jump of more than one level (H2 → H4)
// is the place the "skipped levels" finding refers to.
export default function GeoHeadingOutline({
  core,
  headings,
}: {
  core: GeoCore;
  headings?: HeadingData[];
}) {
  if (!headings || headings.length === 0) return null;

  return (
    <details className="geo:mt-2 geo:border-t geo:border-neutral-100 geo:pt-2">
      <summary className="geo:cursor-pointer geo:text-xs geo:text-neutral-500 geo:select-none">
        📑 {core.t('ui_headingOutline')} ({headings.length})
      </summary>
      <div className="geo:mt-1.5 geo:space-y-0.5 geo:text-xs">
        {headings.map((heading, index) => {
          const jump =
            index > 0 && heading.level - headings[index - 1].level > 1;
          return (
            <div
              key={index}
              className={cn(
                'geo:flex geo:items-baseline geo:gap-1.5',
                jump ? 'geo:text-red-500' : 'geo:text-neutral-600'
              )}
              style={{ paddingLeft: (heading.level - 1) * 12 }}
            >
              <span
                className={cn(
                  'geo:shrink-0 geo:font-mono',
                  jump ? 'geo:text-red-500' : 'geo:text-neutral-400'
                )}
              >
                H{heading.level}
              </span>
              <span className="geo:truncate">{heading.text}</span>
              {jump && (
                <span className="geo:shrink-0 geo:text-[10px]">
                  ↑ {core.t('ui_levelSkipped')}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}
