import Link from 'next/link';
import { measuresOf } from '@core/visibility-evidence';
import { Checklist } from '@/components/checklist';
import { DownloadIcon, ExternalIcon } from '@/components/icons';
import { NoRun } from '@/components/no-run';
import { evidenceAvailable } from '@/lib/evidence';
import { formatDateTime, modelName } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';
import { itemsOf } from '@/lib/progress';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Deliver({ params, searchParams }: Props) {
  const { slug, config, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  if (!current) return <NoRun slug={slug} what="Hier öffnest du den Kundenbericht." />;
  const s = current.snapshot;
  const q = `?run=${encodeURIComponent(current.id)}`;
  const open = itemsOf(config, s).filter((i) => !i.done);
  const measures = measuresOf(s).length;

  return (
    <div className="grid gap-10">
      <section aria-labelledby="h-report" className="max-w-[75ch]">
        <h2 id="h-report" className="text-xl font-bold">
          Schritt 4: Bericht
        </h2>
        <p className="mt-2 text-ink-2">
          Der Kundenbericht fasst den Lauf vom {formatDateTime(s.createdAt)} ({modelName(s.engine.model)}) zusammen: Ergebnis, Vergleich mit den Mitbewerbern, jede Frage, die Empfehlungen und deine Einschätzung. Er öffnet sich in einem neuen Fenster; dort mit
          «Drucken» als PDF speichern.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Link className="btn btn-primary" href={`/marken/${slug}/bericht${q}`} target="_blank" rel="noopener">
            Kundenbericht öffnen <ExternalIcon />
          </Link>
          {measures > 0 && (
            <a className="btn" href={`/marken/${slug}/massnahmen.csv${q}`}>
              <DownloadIcon /> Massnahmen als CSV
            </a>
          )}
        </div>
        {measures === 0 && <p className="help mt-2">Den Massnahmenkatalog als CSV gibt es, sobald die Seiten analysiert sind (Schritt 2).</p>}
      </section>

      <section aria-labelledby="h-ready" className="panel p-5">
        <h3 id="h-ready" className="text-lg font-bold">
          {open.length ? `Vor dem Abgeben: ${open.length} ${open.length === 1 ? 'Punkt ist' : 'Punkte sind'} noch offen` : 'Der Lauf hat alles, was der Bericht braucht'}
        </h3>
        {open.length > 0 ? (
          <>
            <p className="help max-w-[70ch]">Der Bericht lässt sich jederzeit öffnen. Was hier offen ist, fehlt darin oder macht ihn weniger belastbar.</p>
            <div className="mt-2">
              <Checklist items={open} slug={slug} runId={current.id} evidence={evidenceAvailable()} />
            </div>
          </>
        ) : (
          <p className="mt-1 text-ink-2">Alle Punkte aus Einrichten, Messen und Kontrollieren sind erledigt.</p>
        )}
      </section>
    </div>
  );
}
