import { duplicatePages, gapPages, ownPagesOf, sourceGroupsOf, sourceKindLabel, sourceKindOf } from '@core/visibility';
import { Bar } from '@/components/measure';
import { NoRun } from '@/components/no-run';
import { bareUrl } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Sources({ params, searchParams }: Props) {
  const { slug, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  if (!current) return <NoRun slug={slug} what="Hier steht, auf welche Websites sich der Assistent stützt und welche eigenen Seiten er verwendet." />;
  const s = current.snapshot;
  const brand = s.brand.name;
  const groups = sourceGroupsOf(s);
  const ownPages = ownPagesOf(s).slice(0, 25);
  const scores = new Map((s.evidence?.pages ?? []).map((p) => [p.url, p.score]));
  const duplicates = duplicatePages(ownPagesOf(s));
  const domains = s.domains.filter((d) => d.cited > 0 || d.owner).slice(0, 30);
  const gaps = gapPages(s).filter((g) => g.pages.length);
  return (
    <div className="grid gap-10">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-x-12">
        <section aria-labelledby="h-kinds">
          <h2 id="h-kinds" className="text-lg font-bold">
            Worauf sich die Antworten stützen
          </h2>
          <p className="help max-w-[60ch]">
            Anteil der Zitate nach Art der Website.{s.evidence?.sourceKinds ? '' : ' Fein eingeordnet wird mit «Seiten analysieren» im Schritt Messen; bis dahin greifen nur die sicheren Regeln (eigene Seiten, Mitbewerber, Behörden, Wikipedia).'}
          </p>
          {groups.length ? (
            <ul className="mt-4 grid gap-3">
              {groups.map((g) => (
                <li key={String(g.kind)} className="grid grid-cols-[minmax(0,12rem)_1fr_3.25rem] items-center gap-3 text-sm">
                  <span className={`truncate ${g.kind === 'own' ? 'font-bold text-teal-ink' : ''}`}>{sourceKindLabel(g.kind)}</span>
                  <Bar share={g.share} own={g.kind === 'own'} />
                  <span className="num text-right font-semibold">{g.share === 0 ? '<1' : g.share} %</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-ink-2">In diesem Lauf wurde keine Quelle zitiert.</p>
          )}
        </section>

        <section aria-labelledby="h-own">
          <h2 id="h-own" className="text-lg font-bold">
            Eigene Seiten in den Antworten
          </h2>
          <p className="help max-w-[65ch]">Zitiert: Antworten mit der Seite als Quelle. Gefunden: Antworten, bei denen sie in den Suchergebnissen stand. Punkte: Ergebnis der Seitenanalyse (0 bis 30), nach «Seiten prüfen».</p>
          {ownPages.length ? (
            <div className="panel mt-4 overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Seite</th>
                    <th className="num">Zitiert</th>
                    <th className="num">Gefunden</th>
                    <th className="num">Fragen</th>
                    <th className="num">Punkte</th>
                  </tr>
                </thead>
                <tbody>
                  {ownPages.map((p) => (
                    <tr key={p.url}>
                      <td className="max-w-0 w-full truncate">
                        <a href={p.url} target="_blank" rel="noopener nofollow">
                          {bareUrl(p.url)}
                        </a>
                      </td>
                      <td className="num">{p.cited}</td>
                      <td className="num">{p.retrieved}</td>
                      <td className="num">{p.prompts.length}</td>
                      <td className="num">{scores.get(p.url) === undefined ? '–' : Math.round(scores.get(p.url)!)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-ink-2">{(s.brand.domains ?? []).length ? `Keine Seite von ${brand} kam in den Suchergebnissen oder Zitaten vor.` : 'Die Marke hat keine Domain eingetragen; eigene Seiten lassen sich so nicht erkennen.'}</p>
          )}
          {duplicates.length > 0 && <p className="help mt-3">Vermutlich dieselbe Seite unter mehreren Adressen: {duplicates.map((g) => g.map(bareUrl).join(' und ')).join('; ')}.</p>}
        </section>
      </div>

      {gaps.length > 0 && (
        <section aria-labelledby="h-gaps">
          <h2 id="h-gaps" className="text-lg font-bold">
            Wer statt {brand} zitiert wird
          </h2>
          <p className="help max-w-[65ch]">Bei diesen Fragen wurde {brand} nie genannt. Die Seiten darunter dienten stattdessen als Quelle. «Seiten analysieren» im Schritt Messen zeigt, was sie besser machen.</p>
          <ul className="mt-4 grid gap-5 lg:grid-cols-2">
            {gaps.map((g) => (
              <li key={g.prompt.id}>
                <p className="font-semibold">{g.prompt.text}</p>
                <ul className="mt-1 grid gap-0.5 text-sm">
                  {g.pages.map((r) => (
                    <li key={r.url} className="truncate">
                      <a href={r.url} target="_blank" rel="noopener nofollow">
                        {bareUrl(r.url)}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      {domains.length > 0 && (
        <section aria-labelledby="h-domains">
          <h2 id="h-domains" className="text-lg font-bold">
            Zitierte Websites
          </h2>
          <p className="help">Wie viele Antworten eine Website zitieren und wie oft sie in den Suchergebnissen stand.</p>
          <div className="panel mt-4 overflow-x-auto">
            <table className="tbl min-w-[560px]">
              <thead>
                <tr>
                  <th>Website</th>
                  <th>Marke oder Art</th>
                  <th className="num">Zitiert</th>
                  <th className="num">Gefunden</th>
                </tr>
              </thead>
              <tbody>
                {domains.map((d) => (
                  <tr key={d.domain}>
                    <td className={d.owner === brand ? 'font-bold text-teal-ink' : ''}>{d.domain}</td>
                    <td className={d.owner ? '' : 'text-quiet'}>{d.owner ?? sourceKindLabel(sourceKindOf(s, d.domain))}</td>
                    <td className="num">{d.cited}</td>
                    <td className="num">{d.retrieved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
