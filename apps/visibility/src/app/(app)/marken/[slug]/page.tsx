import Link from 'next/link';
import { audiencesOf, intervalFor, percent, type Interval } from '@core/visibility';
import { summaryOf } from '@core/visibility-client-report';
import { Bar, RangeBar, Share } from '@/components/measure';
import { ItemAction, NewRunButton } from '@/components/run-controls';
import { TrackButton } from '@/components/track-button';
import { Trend } from '@/components/trend';
import { evidenceAvailable } from '@/lib/evidence';
import { pct, plural } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';
import { itemsOf, nextOf, STEPS } from '@/lib/progress';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function BrandOverview({ params, searchParams }: Props) {
  const { slug, config, runs } = await loadBrand((await params).slug);
  const { current, previous } = pickRun(runs, (await searchParams).run);

  if (!current) {
    return (
      <div className="max-w-2xl">
        <h2 className="text-xl font-bold">Noch nicht gemessen</h2>
        {config.prompts.length ? (
          <>
            <p className="mt-2 text-ink-2">
              Ein Lauf stellt einem KI-Assistenten (Claude oder ChatGPT) jede der {config.prompts.length} Fragen mehrmals, mit Websuche und ohne. Er dauert einige Minuten und kostet pro Antwort; vor dem Start siehst du, wie viele Anfragen es sind.
            </p>
            <div className="mt-5">
              <NewRunButton label="Ersten Lauf starten" />
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-ink-2">Die Marke hat noch keine Fragen. Ohne Fragen gibt es nichts zu messen.</p>
            <Link href={`/marken/${slug}/einstellungen`} className="btn btn-primary mt-5">
              Fragen erarbeiten
            </Link>
          </>
        )}
      </div>
    );
  }

  const s = current.snapshot;
  const q = `?run=${encodeURIComponent(current.id)}`;
  const brand = s.brand.name;
  const hasDomain = (s.brand.domains ?? []).length > 0;
  const lines = summaryOf(s, previous?.snapshot);
  const metrics: { name: string; text: string; value: Interval | null; skip?: boolean }[] = [
    { name: 'Gefunden', text: `Eine Seite von ${brand} stand in den Suchergebnissen des Assistenten.`, value: intervalFor(s, 'retrieved'), skip: !hasDomain },
    { name: 'Zitiert', text: `Der Assistent gibt eine Seite von ${brand} als Quelle an.`, value: intervalFor(s, 'cited'), skip: !hasDomain },
    { name: 'Genannt', text: `Die Antwort nennt ${brand} beim Namen.`, value: intervalFor(s, 'mentioned') },
    { name: 'Ohne Websuche genannt', text: 'Was das Modell von sich aus weiss, ohne nachzuschlagen.', value: intervalFor(s, 'recall'), skip: !s.summary.recall?.answers },
  ].filter((m) => !m.skip);

  const brands = Object.entries(s.summary.mentions).sort((a, b) => b[1] - a[1]);
  const audiences = audiencesOf(s);
  const discovered = (s.summary.discovered ?? []).filter((d) => !config.competitors.some((c) => c.name.toLowerCase() === d.name.toLowerCase())).slice(0, 12);
  const next = nextOf(config, s);
  const openItems = itemsOf(config, s).filter((i) => !i.done).length;

  return (
    <div className="grid gap-10">
      <section aria-labelledby="h-result" className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <h2 id="h-result" className="text-xl font-bold">
            {s.summary.visibility === null ? 'Keine Antwort erhalten' : `${brand} wird in ${s.summary.visibility}\u00a0% der Antworten genannt`}
          </h2>
          <div className="mt-3 grid max-w-[65ch] gap-2 text-ink-2">
            {lines.slice(1).map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p>
              {s.summary.answers} Antworten auf {s.prompts.length} Fragen{s.summary.errors ? `, ${s.summary.errors} fehlgeschlagen` : ''}. Gefragt wurde über die Schnittstelle des Anbieters; die App kann anders antworten.
            </p>
          </div>
        </div>
        <div className="panel p-5">
          <h3 className="font-semibold">Der Weg in die Antwort</h3>
          <p className="help">Anteil der Antworten, auf einer Skala von 0 bis 100. Das Band zeigt, wo der Wert mit 95 % Sicherheit liegt.</p>
          <dl className="mt-3 divide-y divide-line">
            {metrics.map((m) => (
              <div key={m.name} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 py-3">
                <div>
                  <dt className="font-semibold">{m.name}</dt>
                  <dd className="help">{m.text}</dd>
                </div>
                <dd className="text-right text-[1.0625rem]">
                  <Share value={m.value} />
                </dd>
                <dd className="col-span-2">
                  <RangeBar value={m.value} label={m.name} />
                </dd>
              </div>
            ))}
          </dl>
          {s.summary.kinds && (
            <p className="help mt-2">
              Wo {brand} genannt wird: {s.summary.kinds.recommended} mal empfohlen, {s.summary.kinds.mentioned} mal erwähnt, {s.summary.kinds.negative} mal kritisch.
            </p>
          )}
        </div>
      </section>

      {next && (
        <section aria-labelledby="h-next" className="panel order-first grid gap-x-6 gap-y-3 border-teal-deep/40 bg-teal-wash/40 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="text-xs font-bold tracking-wide text-teal-ink uppercase">
              Nächster Schritt · {next.step} von {STEPS.length}: {STEPS[next.step - 1].label}
            </p>
            <h2 id="h-next" className="mt-1 text-lg font-bold">
              {next.item.title}
            </h2>
            <p className="help max-w-[70ch]">{next.item.text}</p>
            {openItems > 1 && (
              <p className="help mt-1">
                Danach sind noch {openItems - 1} {openItems === 2 ? 'Punkt' : 'Punkte'} offen. Die ganze Liste steht unter <Link href={`/marken/${slug}/abgeben${q}`}>Bericht</Link>.
              </p>
            )}
          </div>
          <ItemAction slug={slug} runId={current.id} action={next.item.action} evidence={evidenceAvailable()} />
        </section>
      )}

      {runs.length > 1 && (
        <section aria-labelledby="h-trend">
          <h2 id="h-trend" className="text-lg font-bold">
            Verlauf
          </h2>
          <p className="help max-w-[65ch]">Genannt, Lauf für Lauf. Der Balken hinter jedem Punkt ist die Bandbreite: Überlappen sich zwei Balken, ist der Unterschied nicht gesichert. Läufe mit anderem Modell oder anderen Fragen sind nicht vergleichbar.</p>
          <div className="panel mt-3 p-4">
            <Trend runs={runs} currentId={current.id} />
          </div>
        </section>
      )}

      <div className="grid gap-10 lg:grid-cols-2 lg:gap-x-12">
        {s.competitors.length > 0 && (
          <section aria-labelledby="h-brands">
            <h2 id="h-brands" className="text-lg font-bold">
              Marken im Vergleich
            </h2>
            <p className="help">Anteil der Antworten, die die Marke nennen. Anteil an allen Nennungen: {pct(s.summary.shareOfVoice)}.</p>
            <ul className="mt-4 grid gap-3">
              {brands.map(([name, n]) => {
                const share = percent(n, s.summary.answers) ?? 0;
                return (
                  <li key={name} className="grid grid-cols-[minmax(0,11rem)_1fr_3rem] items-center gap-3 text-sm">
                    <span className={`truncate ${name === brand ? 'font-bold text-teal-ink' : ''}`}>{name}</span>
                    <Bar share={share} own={name === brand} />
                    <span className="num text-right font-semibold">{share} %</span>
                  </li>
                );
              })}
            </ul>
            {discovered.length > 0 && (
              <div className="mt-6">
                <h3 className="font-semibold">Genannt, aber nicht beobachtet</h3>
                <p className="help">Namen, die der Assistent von sich aus ins Spiel bringt. Ein Klick setzt den Namen auf die Liste der Mitbewerber; er zählt ab dem nächsten Lauf.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {discovered.map((d) => (
                    <TrackButton key={d.name} slug={slug} name={d.name} answers={d.answers} />
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
        <section aria-labelledby="h-audiences">
          <h2 id="h-audiences" className="text-lg font-bold">
            Zielgruppen
          </h2>
          {audiences.length ? (
            <>
              <p className="help">Wie oft die Marke genannt wird, je nachdem, wer fragt.</p>
              <ul className="mt-4 grid gap-4">
                {audiences.map((a) => (
                  <li key={a.audience}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold">{a.audience}</span>
                      <Share value={a.mentioned} />
                    </div>
                    <div className="mt-1.5">
                      <RangeBar value={a.mentioned} label={`Genannt bei ${a.audience}`} />
                    </div>
                    <p className="help mt-1">
                      {plural(a.prompts.length, 'Frage', 'Fragen')}, {a.answered} Antworten{s.audiences?.find((x) => x.name === a.audience)?.description ? ` · ${s.audiences.find((x) => x.name === a.audience)!.description}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="help max-w-[60ch]">Noch keine Frage hat eine Zielgruppe. Mit Zielgruppen zeigt die App, bei wem die Marke ankommt und bei wem nicht, auch für bestehende Läufe.</p>
              <Link href={`/marken/${slug}/einstellungen`} className="btn btn-small mt-3">
                Zielgruppen eintragen
              </Link>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
