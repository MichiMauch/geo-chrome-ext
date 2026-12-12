import Link from 'next/link';
import { daysOf } from '@core/visibility';
import { ArrowIcon } from '@/components/icons';
import { EvidenceButton, NewRunButton, WaveButton, WhenIdle } from '@/components/run-controls';
import { evidenceAvailable } from '@/lib/evidence';
import { formatDateTime, modelName, pct, plural } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';
import { waveAdvice } from '@/lib/progress';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Measure({ params, searchParams }: Props) {
  const { slug, config, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  const s = current?.snapshot ?? null;
  const q = current ? `?run=${encodeURIComponent(current.id)}` : '';
  const needsPages = Boolean(s) && !s?.evidence?.pages && evidenceAvailable();
  const advice = s ? waveAdvice(s) : null;

  return (
    <div className="grid max-w-[75ch] gap-8">
      <WhenIdle
        otherwise={
          <section>
            <h2 className="text-xl font-bold">Die Messung läuft</h2>
            <p className="mt-2 text-ink-2">Die Fragen werden gestellt, danach analysiert die App die Seiten. Du kannst die Seite verlassen und später zurückkommen; hier geht es weiter, sobald alles fertig ist.</p>
          </section>
        }
      >
        {!config.prompts.length ? (
          <section>
            <h2 className="text-xl font-bold">Zuerst braucht es Fragen</h2>
            <p className="mt-2 text-ink-2">Ohne Fragen gibt es nichts zu messen.</p>
            <Link href={`/marken/${slug}/einstellungen`} className="btn btn-primary mt-5">
              Zum Schritt Einrichten
            </Link>
          </section>
        ) : !s || !current ? (
          <section>
            <h2 className="text-xl font-bold">Messung starten</h2>
            <p className="mt-2 text-ink-2">
              Die App stellt einem KI-Assistenten jede der {config.prompts.length} Fragen mehrmals, mit Websuche und ohne, und liest jede Antwort: Wurde eine Seite der Marke gefunden, wurde sie zitiert, wird die Marke genannt? Danach analysiert sie die Seiten
              von selbst. Das dauert einige Minuten und kostet pro Antwort; vor dem Start siehst du, wie viele Anfragen es sind.
            </p>
            <div className="mt-5">
              <NewRunButton label="Messung starten" />
            </div>
          </section>
        ) : needsPages ? (
          <section>
            <h2 className="text-xl font-bold">Die Antworten sind da. Jetzt die Seiten analysieren</h2>
            <p className="mt-2 text-ink-2">
              {plural(s.summary.answers, 'Antwort', 'Antworten')} auf {plural(s.prompts.length, 'Frage', 'Fragen')}. Als Nächstes untersucht die App die eigenen Seiten und die Seiten, die der Assistent stattdessen zitiert hat. Darauf stützen sich die
              Empfehlungen. Das dauert ein paar Minuten und kostet fast nichts.
            </p>
            <div className="mt-5">
              <EvidenceButton runId={current.id} again={false} primary />
            </div>
          </section>
        ) : (
          <>
            <section>
              <h2 className="text-xl font-bold">Die Messung ist fertig</h2>
              <p className="mt-2 text-ink-2">
                {plural(s.summary.answers, 'Antwort', 'Antworten')} auf {plural(s.prompts.length, 'Frage', 'Fragen')} von {modelName(s.engine.model)}
                {s.evidence?.pages ? `, ${plural(s.evidence.pages.length, 'Seite', 'Seiten')} analysiert` : ''}.{' '}
                {s.reviewedAt ? 'Die Kontrolle ist gemacht.' : 'Als Nächstes liest du gegen, was die Antworten über die Marke behaupten.'}
              </p>
              <Link href={s.reviewedAt ? `/marken/${slug}${q}` : `/marken/${slug}/pruefen${q}`} className="btn btn-primary mt-5">
                {s.reviewedAt ? 'Zum Ergebnis' : 'Weiter: Kontrollieren'} <ArrowIcon />
              </Link>
            </section>

            {advice && (
              <section className="rounded-(--radius-control) bg-warn-wash px-4 py-3.5 text-sm">
                <p>{advice.text}</p>
                {!advice.today && (
                  <div className="mt-2.5">
                    <WaveButton runId={current.id} />
                  </div>
                )}
              </section>
            )}

            <details>
              <summary className="text-sm font-semibold text-teal-deep">Weitere Wellen, frühere Messungen, neue Messung</summary>
              <div className="mt-4 grid gap-5">
                <div className="grid gap-2 text-sm text-ink-2">
                  <p>
                    Eine <strong className="text-ink">Welle</strong> stellt dieselben Fragen noch einmal und fügt die Antworten dieser Messung an. Eine <strong className="text-ink">neue Messung</strong> lohnt sich, wenn sich etwas geändert hat: andere Fragen, ein
                    anderer Assistent, oder einige Wochen später als Vergleich.
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <WaveButton runId={current.id} />
                    <NewRunButton label="Neue Messung" quiet />
                  </div>
                </div>
                <div className="panel overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line text-left text-quiet">
                        <th className="px-4 py-2.5 font-semibold">Gestartet</th>
                        <th className="px-4 py-2.5 font-semibold">Assistent</th>
                        <th className="num px-4 py-2.5 text-right font-semibold">Antworten</th>
                        <th className="num px-4 py-2.5 text-right font-semibold">Tage</th>
                        <th className="num px-4 py-2.5 text-right font-semibold">Genannt</th>
                        <th className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {[...runs].reverse().map((r) => {
                        const shown = r.id === current.id;
                        return (
                          <tr key={r.id} className={shown ? 'bg-teal-wash/40' : ''}>
                            <td className="px-4 py-2.5 font-semibold whitespace-nowrap">{formatDateTime(r.snapshot.createdAt)}</td>
                            <td className="px-4 py-2.5">{modelName(r.snapshot.engine.model)}</td>
                            <td className="num px-4 py-2.5 text-right">{r.snapshot.summary.answers}</td>
                            <td className="num px-4 py-2.5 text-right">{daysOf(r.snapshot).length}</td>
                            <td className="num px-4 py-2.5 text-right">{r.snapshot.reviewedAt ? pct(r.snapshot.summary.visibility) : '–'}</td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">{shown ? <span className="text-quiet">wird angezeigt</span> : <Link href={`/marken/${slug}/messen?run=${encodeURIComponent(r.id)}`}>anzeigen</Link>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </>
        )}
      </WhenIdle>
    </div>
  );
}
