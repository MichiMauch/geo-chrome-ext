import Link from 'next/link';
import type { AnswerEntry, PromptResult } from '@core/visibility';
import { renderMarkdown } from '@core/markdown';
import { ChevronIcon } from '@/components/icons';
import { Dots } from '@/components/measure';
import { NoRun } from '@/components/no-run';
import { bareUrl, formatDateTime } from '@/lib/format';
import { loadBrand, pickRun } from '@/lib/load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[]; zeige?: string }> };

const KIND = { recommended: 'empfohlen', mentioned: 'erwähnt', negative: 'kritisch' } as const;

function state(p: PromptResult): { label: string; tone: string } {
  if (p.answered === 0) return { label: 'Keine Antwort', tone: 'tag-bad' };
  if (p.mentioned === p.answered) return { label: 'Immer genannt', tone: 'tag-good' };
  if (p.mentioned === 0) return { label: 'Nie genannt', tone: 'tag-bad' };
  return { label: 'Manchmal genannt', tone: 'tag-warn' };
}

function Answer({ a, hasDomain }: { a: AnswerEntry; hasDomain: boolean }) {
  if (a.error) {
    return (
      <li className="py-3">
        <p className="text-sm font-semibold text-bad">Antwort {a.run}: Anfrage fehlgeschlagen</p>
        <p className="help">{a.error}</p>
      </li>
    );
  }
  const named = a.brandRank != null;
  return (
    <li>
      <details className="group/answer">
        <summary className="flex list-none flex-wrap items-center gap-2 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
          <ChevronIcon className="text-quiet transition-transform group-open/answer:rotate-90" />
          <span className="font-semibold">{a.recall ? `Ohne Websuche ${a.run}` : `Antwort ${a.run}`}</span>
          <span className={`tag ${named ? 'tag-teal' : ''}`}>{named ? `genannt, als ${a.brandRank}. Marke` : 'nicht genannt'}</span>
          {a.brandKind && <span className={`tag ${a.brandKind === 'negative' ? 'tag-bad' : ''}`}>{KIND[a.brandKind]}</span>}
          {hasDomain && !a.recall && <span className={`tag ${a.brandCited ? 'tag-teal' : ''}`}>{a.brandCited ? 'zitiert' : a.brandRetrieved ? 'gefunden, nicht zitiert' : 'nicht gefunden'}</span>}
          {a.askedAt && <span className="text-quiet">{formatDateTime(a.askedAt)}</span>}
        </summary>
        <div className="pb-4 pl-6">
          {(a.queries ?? []).length > 0 && (
            <p className="help mb-2">
              Der Assistent suchte nach: {(a.queries ?? []).join(' · ')}
            </p>
          )}
          <div dangerouslySetInnerHTML={{ __html: renderMarkdown(a.text ?? '') }} />
          {(a.cited ?? []).length > 0 && (
            <>
              <p className="mt-3 text-sm font-semibold">Zitierte Quellen</p>
              <ul className="mt-1 grid gap-0.5 text-sm">
                {(a.cited ?? []).map((c) => (
                  <li key={c.url} className="truncate">
                    <a href={c.url} rel="noopener nofollow" target="_blank">
                      {bareUrl(c.url)}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </details>
    </li>
  );
}

export default async function Questions({ params, searchParams }: Props) {
  const { slug, runs } = await loadBrand((await params).slug);
  const query = await searchParams;
  const { current } = pickRun(runs, query.run);
  if (!current) return <NoRun slug={slug} what="Hier steht jede Frage mit allen Antworten, die der Assistent gegeben hat." />;
  const s = current.snapshot;
  const hasDomain = (s.brand.domains ?? []).length > 0;
  const gapsOnly = query.zeige === 'luecken';
  const shown = gapsOnly ? s.prompts.filter((p) => p.mentioned < p.answered || p.answered === 0) : s.prompts;
  const gaps = s.prompts.filter((p) => p.mentioned < p.answered || p.answered === 0).length;
  const link = (only: boolean) => `/marken/${slug}/fragen?run=${encodeURIComponent(current.id)}${only ? '&zeige=luecken' : ''}`;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[65ch]">
          <h2 className="text-xl font-bold">Fragen und Antworten</h2>
          <p className="mt-1 text-ink-2">Ein Punkt pro Antwort. Gefunden: eine eigene Seite stand in den Suchergebnissen. Zitiert: sie wurde als Quelle angegeben. Genannt: die Antwort nennt die Marke.</p>
        </div>
        <div className="flex gap-1 rounded-(--radius-control) bg-sunk p-1 text-sm font-semibold" role="group" aria-label="Fragen filtern">
          {[
            [false, `Alle ${s.prompts.length}`],
            [true, `Mit Lücken ${gaps}`],
          ].map(([only, label]) => (
            <Link key={String(only)} href={link(only as boolean)} aria-current={gapsOnly === only ? 'true' : undefined} className={`rounded-[6px] px-3 py-1.5 no-underline ${gapsOnly === only ? 'bg-surface text-ink shadow-sm' : 'text-quiet hover:text-ink'}`}>
              {label}
            </Link>
          ))}
        </div>
      </div>

      {shown.length === 0 && <p className="mt-8 text-ink-2">Keine Frage mit Lücken: Die Marke wird in jeder Antwort genannt.</p>}
      <ul className="mt-6 grid gap-4">
        {shown.map((p) => {
          const st = state(p);
          const others = Object.entries(p.competitors)
            .filter(([, n]) => n > 0)
            .sort((a, b) => b[1] - a[1]);
          return (
            <li key={p.id} className="panel p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <h3 className="max-w-[60ch] font-semibold">{p.text}</h3>
                <span className={`tag ${st.tone}`}>{st.label}</span>
              </div>
              <p className="help mt-1">{[p.topic && `Thema: ${p.topic}`, p.audience && `Zielgruppe: ${p.audience}`, p.source && `Herkunft: ${p.source}`].filter(Boolean).join(' · ')}</p>
              <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 text-sm">
                {hasDomain && (
                  <>
                    <div>
                      <dt className="help">Gefunden</dt>
                      <dd>
                        <Dots prompt={p} on={(i) => Boolean(p.answers[i].brandRetrieved)} label="Gefunden" />
                      </dd>
                    </div>
                    <div>
                      <dt className="help">Zitiert</dt>
                      <dd>
                        <Dots prompt={p} on={(i) => Boolean(p.answers[i].brandCited)} label="Zitiert" />
                      </dd>
                    </div>
                  </>
                )}
                <div>
                  <dt className="help">Genannt</dt>
                  <dd>
                    <Dots prompt={p} on={(i) => p.answers[i].brandRank != null} label="Genannt" />
                  </dd>
                </div>
                {p.recall?.answered ? (
                  <div>
                    <dt className="help">Ohne Websuche genannt</dt>
                    <dd className="num text-quiet">
                      {p.recall.mentioned}/{p.recall.answered}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {others.length > 0 && (
                <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="text-quiet">Auch genannt:</span>
                  {others.map(([name, n]) => (
                    <span key={name} className="tag">
                      {name}{' '}
                      <span className="num font-normal">
                        {n}/{p.answered}
                      </span>
                    </span>
                  ))}
                </p>
              )}
              <ul className="mt-3 divide-y divide-line border-t border-line">
                {p.answers.map((a) => (
                  <Answer key={`s${a.run}`} a={a} hasDomain={hasDomain} />
                ))}
                {(p.recall?.answers ?? []).map((a) => (
                  <Answer key={`r${a.run}`} a={{ ...a, recall: true }} hasDomain={hasDomain} />
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </>
  );
}
