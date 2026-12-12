import { intervalFor } from '@core/visibility';
import { formatDayMonth, modelName } from '@/lib/format';
import type { StoredRun } from '@/lib/store';

/** Share of answers naming the brand, run by run, each with its range. */
export function Trend({ runs, currentId }: { runs: StoredRun[]; currentId: string }) {
  const points = runs.slice(-12).map((r) => ({ run: r, range: intervalFor(r.snapshot, 'mentioned') }));
  const w = 760;
  const h = 230;
  const left = 64;
  const right = 44;
  const top = 34;
  const bottom = 30;
  const x = (i: number) => (points.length === 1 ? (left + w - right) / 2 : left + (i * (w - left - right)) / (points.length - 1));
  const y = (v: number) => top + ((100 - v) * (h - top - bottom)) / 100;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.range?.share ?? 0).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full max-w-[760px]" role="img" aria-label="Verlauf: Anteil der Antworten, die die Marke nennen, pro Messung mit Bandbreite">
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line x1={left} x2={w - right} y1={y(v)} y2={y(v)} stroke="#e3e8ef" />
          <text x={left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#586579">
            {v}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke="#0f766e" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p, i) => {
        const current = p.run.id === currentId;
        // A new model moves the values without anything having changed for the brand.
        const switched = i > 0 && points[i - 1].run.snapshot.engine.model !== p.run.snapshot.engine.model;
        return (
          <g key={p.run.id}>
            {switched && (
              <>
                <line x1={x(i) - 16} x2={x(i) - 16} y1={top - 6} y2={h - bottom} stroke="#a44a06" strokeDasharray="4 4" />
                <text x={x(i) - 22} y={top + 6} textAnchor="end" fontSize="11" fill="#a44a06">
                  ab hier {modelName(p.run.snapshot.engine.model)}
                </text>
              </>
            )}
            {p.range && <line x1={x(i)} x2={x(i)} y1={y(p.range.high)} y2={y(p.range.low)} stroke="#33cccc" strokeOpacity="0.55" strokeWidth="8" strokeLinecap="round" />}
            <circle cx={x(i)} cy={y(p.range?.share ?? 0)} r={current ? 5.5 : 4} fill={current ? '#0f766e' : '#fff'} stroke="#0f766e" strokeWidth="2" />
            <text x={x(i)} y={y(p.range?.high ?? 0) - 9} textAnchor="middle" fontSize="12" fontWeight="600" fill="#0f172a">
              {p.range ? `${p.range.share} %` : '–'}
            </text>
            <text x={x(i)} y={h - 9} textAnchor="middle" fontSize="11" fill="#586579">
              {formatDayMonth(p.run.snapshot.createdAt)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
