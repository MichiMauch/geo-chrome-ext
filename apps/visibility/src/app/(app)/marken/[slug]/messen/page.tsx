import Link from 'next/link';
import { daysOf } from '@core/visibility';
import { Checklist } from '@/components/checklist';
import { NewRunButton } from '@/components/run-controls';
import { evidenceAvailable } from '@/lib/evidence';
import { formatDateTime, modelName, pct } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';
import { itemsOf } from '@/lib/progress';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Measure({ params, searchParams }: Props) {
  const { slug, config, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  const items = itemsOf(config, current?.snapshot ?? null).filter((i) => i.step === 'measure');
  const open = items.filter((i) => !i.done).length;

  return (
    <div className="grid gap-10">
      <section aria-labelledby="h-measure" className="max-w-[75ch]">
        <h2 id="h-measure" className="text-xl font-bold">
          Schritt 2: Messen
        </h2>
        <div className="mt-2 grid gap-2 text-ink-2">
          <p>
            Ein <strong className="text-ink">Lauf</strong> stellt einem KI-Assistenten jede der {config.prompts.length} Fragen mehrmals, mit Websuche und ohne, und liest jede Antwort: Wurde eine Seite der Marke gefunden, wurde sie zitiert, wird die Marke genannt?
          </p>
          <p>
            Eine <strong className="text-ink">Welle</strong> stellt dieselben Fragen noch einmal, am besten an einem anderen Tag, und fügt die Antworten dem Lauf an. Die <strong className="text-ink">Seitenanalyse</strong> untersucht danach die eigenen und die stattdessen
            zitierten Seiten; darauf stützen sich die Empfehlungen.
          </p>
        </div>
        {!config.prompts.length && (
          <p className="mt-4 rounded-(--radius-control) bg-warn-wash px-3.5 py-3 text-sm">
            Die Marke hat noch keine Fragen. Zuerst <Link href={`/marken/${slug}/einstellungen`}>Schritt 1: Einrichten</Link>.
          </p>
        )}
      </section>

      {config.prompts.length > 0 && (
        <section aria-labelledby="h-state" className="panel p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="h-state" className="text-lg font-bold">
              {!current ? 'Noch nicht gemessen' : open ? 'Was der Messung noch fehlt' : 'Die Messung ist vollständig'}
            </h3>
            {current && <span className="text-sm text-quiet">Lauf vom {formatDateTime(current.snapshot.createdAt)}</span>}
          </div>
          <div className="mt-2">
            <Checklist items={items} slug={slug} runId={current?.id ?? null} evidence={evidenceAvailable()} />
          </div>
          {current && !open && (
            <p className="mt-3 text-ink-2">
              Weiter mit <Link href={`/marken/${slug}/pruefen?run=${encodeURIComponent(current.id)}`}>Schritt 3: Kontrollieren</Link>.
            </p>
          )}
        </section>
      )}

      {runs.length > 0 && (
        <section aria-labelledby="h-runs">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="max-w-[65ch]">
              <h3 id="h-runs" className="text-lg font-bold">
                Läufe
              </h3>
              <p className="help">Ein neuer Lauf lohnt sich, wenn sich etwas geändert hat: andere Fragen, ein anderer Assistent, oder einige Wochen später als Vergleich. Sonst reicht eine Welle.</p>
            </div>
            <NewRunButton label="Neuer Lauf" quiet />
          </div>
          <div className="panel mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-quiet">
                  <th className="px-4 py-2.5 font-semibold">Gestartet</th>
                  <th className="px-4 py-2.5 font-semibold">Assistent</th>
                  <th className="num px-4 py-2.5 text-right font-semibold">Antworten</th>
                  <th className="num px-4 py-2.5 text-right font-semibold">Tage</th>
                  <th className="num px-4 py-2.5 text-right font-semibold">Genannt</th>
                  <th className="px-4 py-2.5 font-semibold">Seiten</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...runs].reverse().map((r) => {
                  const shown = r.id === current?.id;
                  return (
                    <tr key={r.id} className={shown ? 'bg-teal-wash/40' : ''}>
                      <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{formatDateTime(r.snapshot.createdAt)}</td>
                      <td className="px-4 py-2.5">{modelName(r.snapshot.engine.model)}</td>
                      <td className="num px-4 py-2.5 text-right">{r.snapshot.summary.answers}</td>
                      <td className="num px-4 py-2.5 text-right">{daysOf(r.snapshot).length}</td>
                      <td className="num px-4 py-2.5 text-right">{pct(r.snapshot.summary.visibility)}</td>
                      <td className="px-4 py-2.5">{r.snapshot.evidence?.pages ? 'analysiert' : 'offen'}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">{shown ? <span className="text-quiet">wird angezeigt</span> : <Link href={`/marken/${slug}/messen?run=${encodeURIComponent(r.id)}`}>anzeigen</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
