import { EFFORT, measuresOf, OWNER } from '@core/visibility-evidence';
import { recommendationsOf } from '@core/visibility-client-report';
import { DownloadIcon } from '@/components/icons';
import { NoRun } from '@/components/no-run';
import { EvidenceButton } from '@/components/run-controls';
import { evidenceAvailable } from '@/lib/evidence';
import { bareUrl, formatDateTime } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Measures({ params, searchParams }: Props) {
  const { slug, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  if (!current) return <NoRun slug={slug} what="Hier steht, was an den eigenen Seiten zu tun ist, damit der Assistent sie findet und zitiert." />;
  const s = current.snapshot;
  const measures = measuresOf(s);
  const recommendations = recommendationsOf(s);
  const checked = s.evidence?.pages?.length ?? 0;
  const main = (s.brand.domains ?? [])[0];
  const short = (url: string) => {
    const bare = bareUrl(url);
    return main && bare.startsWith(`${main}/`) ? bare.slice(main.length) : bare === main ? '/' : bare;
  };
  const crawlers = s.evidence?.crawlers;
  return (
    <div className="grid gap-10">
      <section aria-labelledby="h-recs">
        <h2 id="h-recs" className="text-xl font-bold">
          Empfehlungen
        </h2>
        <p className="mt-1 max-w-[65ch] text-ink-2">Abgeleitet daraus, wo die Marke auf dem Weg in die Antwort herausfällt: nicht gefunden, gefunden aber nicht zitiert, zitiert aber nicht genannt. So stehen sie auch im Kundenbericht.</p>
        {recommendations.length ? (
          <ol className="mt-5 grid max-w-[75ch] gap-5">
            {recommendations.map((r, i) => (
              <li key={r.key} className="grid grid-cols-[1.75rem_1fr] gap-x-3">
                <span className="num mt-0.5 flex size-6 items-center justify-center rounded-full bg-teal-wash text-[0.8125rem] font-bold text-teal-ink">{i + 1}</span>
                <div>
                  <h3 className="font-semibold">{r.title}</h3>
                  <p className="text-ink-2">{r.text}</p>
                  {r.items.length > 0 && (
                    <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-ink-2">
                      {r.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                  {(r.prompts.length > 0 || r.links.length > 0) && (
                    <details className="mt-2 text-sm">
                      <summary className="font-semibold text-teal-deep">
                        {[r.prompts.length ? `${r.prompts.length} ${r.prompts.length === 1 ? 'Frage' : 'Fragen'}` : null, r.links.length ? `${r.links.length} ${r.links.length === 1 ? 'Seite' : 'Seiten'}` : null].filter(Boolean).join(', ')} dazu
                      </summary>
                      <ul className="mt-2 grid gap-1 text-ink-2">
                        {r.prompts.map((p) => (
                          <li key={p.id}>
                            {p.text} <span className="num text-quiet">· genannt {p.mentioned}/{p.answered}</span>
                          </li>
                        ))}
                      </ul>
                      {r.links.length > 0 && (
                        <ul className="mt-2 grid gap-0.5">
                          {r.links.map((l) => (
                            <li key={l.url} className="truncate">
                              <a href={l.url} target="_blank" rel="noopener nofollow">
                                {bareUrl(l.url)}
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-ink-2">Aus diesem Lauf ergibt sich keine Empfehlung.</p>
        )}
      </section>

      <section aria-labelledby="h-measures">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-[65ch]">
            <h2 id="h-measures" className="text-xl font-bold">
              Massnahmenkatalog
            </h2>
            <p className="mt-1 text-ink-2">
              {checked
                ? `Was die Seitenanalyse auf ${checked} eigenen Seiten findet: der Startseite und den Seiten, die in den Antworten am häufigsten vorkommen. P1 wirkt am stärksten. Geprüft am ${formatDateTime(s.evidence!.checkedAt)}.`
                : '«Seiten analysieren» untersucht die Startseite und die meistverwendeten eigenen Seiten, vergleicht sie mit den stattdessen zitierten Seiten und ordnet die zitierten Quellen ein. Das dauert ein bis zwei Minuten und kostet fast nichts.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {measures.length > 0 && (
              <a className="btn btn-small" href={`/marken/${slug}/massnahmen.csv?run=${encodeURIComponent(current.id)}`}>
                <DownloadIcon /> Als CSV
              </a>
            )}
            {evidenceAvailable() ? <EvidenceButton runId={current.id} again={checked > 0} /> : <span className="help">Die Seitenanalyse ist auf diesem Server nicht eingerichtet.</span>}
          </div>
        </div>
        {crawlers && (
          <p className={`mt-4 max-w-[75ch] rounded-(--radius-control) px-3.5 py-3 text-sm ${crawlers.status === 'blocked' ? 'bg-bad-wash' : crawlers.status === 'open' ? 'bg-good-wash' : 'bg-sunk'}`}>
            <strong>{{ open: 'KI-Crawler sind zugelassen.', blocked: 'KI-Crawler sind eingeschränkt.', unknown: 'Ob KI-Crawler zugelassen sind, liess sich nicht feststellen.' }[crawlers.status]}</strong> Geprüft an {bareUrl(crawlers.url)}: robots.txt und ein Abruf mit den Kennungen der Crawler.
          </p>
        )}
        {measures.length > 0 ? (
          <div className="panel mt-5 overflow-x-auto">
            <table className="tbl min-w-[820px]">
              <thead>
                <tr>
                  <th>Priorität</th>
                  <th className="w-[46%]">Massnahme</th>
                  <th>Zuständig</th>
                  <th>Aufwand</th>
                  <th>Seiten</th>
                </tr>
              </thead>
              <tbody>
                {measures.map((m) => (
                  <tr key={m.key}>
                    <td>
                      <span className={`tag ${m.priority === 1 ? 'tag-bad' : m.priority === 2 ? 'tag-warn' : ''}`}>P{m.priority}</span>
                    </td>
                    <td>{m.text}</td>
                    <td>{OWNER[m.owner]}</td>
                    <td>{EFFORT[m.effort]}</td>
                    <td className="text-[0.8125rem] leading-relaxed break-all text-ink-2">
                      {m.pages.length === checked && checked > 1
                        ? `alle ${checked} analysierten Seiten`
                        : m.pages.map((url) => (
                            <span key={url} className="block">
                              {short(url)}
                            </span>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : checked ? (
          <p className="mt-5 text-ink-2">Die Seitenanalyse hat auf den eigenen Seiten nichts gefunden.</p>
        ) : null}
      </section>
    </div>
  );
}
