import Link from 'next/link';
import { STEPS, stageOf } from '@/lib/progress';
import { intervalFor } from '@core/visibility';
import { ArrowIcon, PlusIcon } from '@/components/icons';
import { RangeBar, Share } from '@/components/measure';
import { changeSince } from '@/lib/compare';
import { formatDate, plural } from '@/lib/format';
import { recovered, runningFor } from '@/lib/jobs';
import { store } from '@/lib/store';

export const dynamic = 'force-dynamic';

const CHANGE_TAG = { up: 'tag-good', down: 'tag-bad', same: '', incomparable: '', first: '' } as const;

export default async function Brands() {
  await recovered();
  const brands = await Promise.all(
    (await store().listBrands()).map(async (b) => {
      const runs = await store().listRuns(b.slug);
      return { ...b, runs, last: runs.at(-1)?.snapshot ?? null, before: runs.at(-2)?.snapshot ?? null, busy: Boolean(runningFor(b.slug)) };
    })
  );

  if (!brands.length) {
    return (
      <div className="mx-auto max-w-2xl pt-6">
        <h1 className="text-2xl font-bold">Nennen KI-Assistenten die Marke?</h1>
        <p className="mt-3 text-ink-2">
          Diese App stellt einem KI-Assistenten die Fragen, die Kundinnen und Kunden stellen würden, mehrmals und mit Websuche. Sie liest jede Antwort: Wurde eine Seite der Marke gefunden, wurde sie als Quelle zitiert, wird die Marke genannt? Daraus
          entsteht der Bericht für den Kunden.
        </p>
        <ol className="mt-7 grid gap-5">
          {[
            ['Einrichten', 'Name oder Website genügt. Claude recherchiert die Marke, schlägt Zielgruppen, Themen und Mitbewerber vor und schreibt die Fragen; du passt an.'],
            ['Messen', 'Ein Lauf stellt jede Frage mehrmals einem KI-Assistenten. Er dauert einige Minuten und kostet pro Antwort; vor dem Start steht, wie viele Anfragen es sind. Danach analysiert die App die Seiten.'],
            ['Kontrollieren', 'Du liest gegen, was die Antworten über die Marke behaupten, und schreibst die Einschätzung.'],
            ['Ergebnis', 'Erst jetzt zeigt die App das Ergebnis. Von dort öffnest du den Kundenbericht und speicherst ihn als PDF.'],
          ].map(([title, text], i) => (
            <li key={title} className="grid grid-cols-[2rem_1fr] gap-x-3">
              <span className="num mt-0.5 flex size-7 items-center justify-center rounded-full bg-teal-wash text-sm font-bold text-teal-ink">{i + 1}</span>
              <div>
                <h2 className="font-semibold">{title}</h2>
                <p className="text-ink-2">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <Link href="/marken/neu" className="btn btn-primary mt-8">
          <PlusIcon /> Erste Marke anlegen
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold">Marken</h1>
          <p className="mt-1 text-ink-2">Pro Marke eine Liste von Fragen, die einem KI-Assistenten regelmässig gestellt werden. «Genannt» ist der Anteil der Antworten, die die Marke nennen, mit der Bandbreite, in der der Wert liegen kann.</p>
        </div>
        <Link href="/marken/neu" className="btn btn-primary">
          <PlusIcon /> Neue Marke
        </Link>
      </div>

      <div className="panel mt-6 overflow-x-auto">
        <table className="tbl min-w-[760px]">
          <thead>
            <tr>
              <th>Marke</th>
              <th className="w-[30%]">Genannt</th>
              <th>Seit der Messung davor</th>
              <th>Letzte Messung</th>
              <th className="num">Umfang</th>
              <th>
                <span className="sr-only">Öffnen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {brands.map((b) => {
              // The result of a brand is shown once its steps are done; until then the list names the step it is at.
              const stage = stageOf(b.config, b.last, b.busy);
              const ready = stage === 'result' && b.last;
              const range = ready ? intervalFor(b.last!, 'mentioned') : null;
              const change = ready ? changeSince(b.last!, b.before) : null;
              return (
                <tr key={b.slug} className="group relative transition-colors hover:bg-ground">
                  <td>
                    <Link href={`/marken/${b.slug}`} className="font-semibold text-ink no-underline after:absolute after:inset-0 hover:text-ink">
                      {b.config.brand.name}
                    </Link>
                    <div className="text-[0.8125rem] text-quiet">{b.config.brand.domains?.[0] ?? 'ohne Domain'}</div>
                  </td>
                  <td>
                    {ready ? (
                      <div className="grid grid-cols-[5.5rem_1fr] items-center gap-3">
                        <Share value={range} />
                        <RangeBar value={range} label="Genannt" />
                      </div>
                    ) : (
                      <span className="text-ink-2">
                        Schritt {STEPS.findIndex((x) => x.id === stage) + 1} von {STEPS.length}: {STEPS.find((x) => x.id === stage)!.label}
                      </span>
                    )}
                  </td>
                  <td>{b.busy ? <span className="tag tag-teal">Läuft gerade</span> : change && change.kind !== 'first' ? <span className={`tag ${CHANGE_TAG[change.kind]}`} title={change.text}>{change.label}</span> : <span className="text-quiet">–</span>}</td>
                  <td className="whitespace-nowrap text-ink-2">{b.last ? formatDate(b.last.createdAt) : '–'}</td>
                  <td className="num text-ink-2">
                    {plural(b.config.prompts.length, 'Frage', 'Fragen')} · {plural(b.runs.length, 'Messung', 'Messungen')}
                  </td>
                  <td className="w-8 text-quiet group-hover:text-teal-deep">
                    <ArrowIcon />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
