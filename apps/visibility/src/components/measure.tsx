// How a measured share is drawn everywhere in the app: the value on a scale
// from 0 to 100 with the range it could lie in. A share never appears
// without its range.
import type { Interval, PromptResult } from '@core/visibility';

export function RangeBar({ value, tone = 'teal', label }: { value: Interval | null; tone?: 'teal' | 'slate'; label: string }) {
  if (!value) return <div className="h-2 rounded-full bg-sunk" role="img" aria-label={`${label}: keine Antworten`} />;
  const band = tone === 'teal' ? 'bg-teal/45' : 'bg-slate-300';
  const tick = tone === 'teal' ? 'bg-teal-deep' : 'bg-slate-600';
  return (
    <div className="relative h-2 rounded-full bg-sunk" role="img" aria-label={`${label}: ${value.share} Prozent, Bandbreite ${value.low} bis ${value.high} Prozent`}>
      <div className={`absolute inset-y-0 rounded-full ${band}`} style={{ left: `${value.low}%`, width: `${Math.max(value.high - value.low, 1.5)}%` }} />
      <div className={`absolute -inset-y-[3px] w-[3px] -translate-x-1/2 rounded-full ${tick}`} style={{ left: `${Math.min(Math.max(value.share, 0.5), 99.5)}%` }} />
    </div>
  );
}

export function Share({ value }: { value: Interval | null }) {
  if (!value) return <span className="text-quiet">–</span>;
  return (
    <span className="num whitespace-nowrap">
      <strong className="font-semibold">{value.share}&nbsp;%</strong> <span className="text-quiet">{value.low}–{value.high}</span>
    </span>
  );
}

/** One dot per answer of a question: filled where `on` holds, red for a failed request. */
export function Dots({ prompt, on, label }: { prompt: PromptResult; on: (i: number) => boolean; label: string }) {
  const count = prompt.answers.filter((a, i) => !a.error && on(i)).length;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex flex-wrap gap-[3px]" role="img" aria-label={`${label}: ${count} von ${prompt.answered}`}>
        {prompt.answers.map((a, i) => (
          <span key={i} className={`size-2.5 rounded-full ${a.error ? 'bg-bad' : on(i) ? 'bg-teal-deep' : 'bg-slate-200'}`} />
        ))}
      </span>
      <span className="num text-sm text-quiet">
        {count}/{prompt.answered}
      </span>
    </span>
  );
}

/** A plain share bar for comparisons where no range applies (brands, kinds of source). */
export function Bar({ share, own = false }: { share: number; own?: boolean }) {
  return (
    <div className="h-2 rounded-full bg-sunk">
      <div className={`h-full rounded-full ${own ? 'bg-teal-deep' : 'bg-slate-300'}`} style={{ width: `${Math.max(share, share > 0 ? 1.5 : 0)}%` }} />
    </div>
  );
}
