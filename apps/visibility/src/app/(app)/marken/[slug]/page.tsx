import Link from 'next/link';
import { appAgreement, audiencesOf, claimsOf, daysOf, intervalFor, percent, type Interval } from '@core/visibility';
import { summaryOf } from '@core/visibility-client-report';
import { CheckIcon } from '@/components/icons';
import { Bar, RangeBar, Share } from '@/components/measure';
import { EvidenceButton, NewRunButton, WaveButton } from '@/components/run-controls';
import { TrackButton } from '@/components/track-button';
import { Trend } from '@/components/trend';
import { evidenceAvailable } from '@/lib/evidence';
import { pct, plural } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

function Step({ done, title, text, action }: { done: boolean; title: string; text: string; action?: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_1fr] items-start gap-x-3 gap-y-2 py-3.5 sm:grid-cols-[1.5rem_1fr_auto]">
      <span className={`mt-0.5 flex size-5 items-center justify-center rounded-full ${done ? 'bg-good text-white' : 'border-[1.5px] border-line-strong'}`} aria-hidden="true">
        {done && <CheckIcon width={12} height={12} strokeWidth={2.2} />}
      </span>
      <div>
        <p className="font-semibold">
          <span className="sr-only">{done ? 'Erledigt: ' : 'Offen: '}</span>
          {title}
        </p>
        <p className="help">{text}</p>
      </div>
      {action && <div className="col-start-2 sm:col-start-3">{action}</div>}
    </li>
  );
}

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

  const days = daysOf(s).length;
  const claims = claimsOf(s);
  const openClaims = claims.filter((c) => c.review.verdict === 'open').length;
  const agreement = appAgreement(s);
  const brands = Object.entries(s.summary.mentions).sort((a, b) => b[1] - a[1]);
  const audiences = audiencesOf(s);
  const discovered = (s.summary.discovered ?? []).filter((d) => !config.competitors.some((c) => c.name.toLowerCase() === d.name.toLowerCase())).slice(0, 12);
  const crawler = s.evidence?.crawlers ? { open: 'KI-Crawler zugelassen', blocked: 'KI-Crawler eingeschränkt', unknown: 'Zugang für KI-Crawler nicht feststellbar' }[s.evidence.crawlers.status] : null;
  const steps = [
    { done: s.prompts.length >= 10, title: plural(s.prompts.length, 'Frage', 'Fragen'), text: 'Ab zehn Fragen trägt das Ergebnis. Mehr Fragen zählen stärker als mehr Wiederholungen.', action: <Link className="btn btn-small" href={`/marken/${slug}/einstellungen`}>Fragen bearbeiten</Link> },
    { done: s.summary.answers >= 50, title: plural(s.summary.answers, 'Antwort', 'Antworten'), text: 'Ab fünfzig Antworten wird die Bandbreite eng genug für einen Vergleich über die Zeit.', action: <WaveButton runId={current.id} /> },
    { done: days >= 2, title: days === 1 ? 'An einem Tag erhoben' : `An ${days} Tagen erhoben`, text: 'Antworten eines Tages stützen sich auf dieselben Suchergebnisse. Eine Welle an einem anderen Tag macht sie unabhängiger.' },
    {
      done: Boolean(s.evidence?.pages),
      title: s.evidence ? `Seiten geprüft${crawler ? `, ${crawler}` : ''}` : 'Seiten noch nicht geprüft',
      text: 'Die Seitenanalyse der eigenen und der stattdessen zitierten Seiten: der Beleg hinter den Empfehlungen und die Grundlage des Massnahmenkatalogs.',
      action: evidenceAvailable() ? <EvidenceButton runId={current.id} again={Boolean(s.evidence?.pages)} /> : undefined,
    },
    {
      done: Boolean(s.summary.kinds) && openClaims === 0,
      title: s.summary.kinds ? `${plural(claims.length, 'Aussage', 'Aussagen')} über die Marke, ${openClaims} ungeprüft` : 'Antworten nicht eingestuft',
      text: 'Stimmt, was die Antworten über die Marke behaupten? Falsche Aussagen kommen mit der Richtigstellung in den Bericht.',
      action: <Link className="btn btn-small" href={`/marken/${slug}/pruefen${q}`}>Aussagen prüfen</Link>,
    },
    {
      done: agreement.checked > 0,
      title: agreement.checked ? `Abgleich mit der App: ${agreement.agree} von ${agreement.checked} stimmen überein` : 'Kein Abgleich mit der App',
      text: 'Gemessen wird über die Schnittstelle. Einige Fragen von Hand in der App zu stellen zeigt, ob sie dasselbe sagt.',
      action: <Link className="btn btn-small" href={`/marken/${slug}/pruefen${q}#app`}>Stichprobe</Link>,
    },
    { done: Boolean(s.assessment?.text), title: s.assessment?.text ? 'Einschätzung geschrieben' : 'Einschätzung fehlt', text: 'Was die Zahlen für diesen Kunden heissen und was zuerst zu tun ist. Diesen Teil kann nur ein Mensch schreiben.', action: <Link className="btn btn-small" href={`/marken/${slug}/pruefen${q}`}>Schreiben</Link> },
  ];
  const open = steps.filter((x) => !x.done).length;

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

      <section aria-labelledby="h-steps" className="panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="h-steps" className="text-lg font-bold">
            {open ? `Was dem Lauf noch fehlt, bevor der Bericht hält` : 'Der Lauf hat alles, was der Bericht braucht'}
          </h2>
          <span className="num text-sm text-quiet">
            {steps.length - open} von {steps.length} erledigt
          </span>
        </div>
        <ul className="mt-2 divide-y divide-line">
          {steps.map((step) => (
            <Step key={step.title} {...step} />
          ))}
        </ul>
      </section>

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
