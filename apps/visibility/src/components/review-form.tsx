'use client';

// Where a person adds what no measurement can: the assessment, whether the
// statements about the brand are true, a look at the kinds of mention and a
// spot check against the assistant's own app.
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { saveReview } from '@/app/actions';
import { useToast } from './toast';

export interface ReviewData {
  assessment: string;
  author: string;
  app: string;
  claims: { id: string; text: string; question: string; verdict: 'open' | 'true' | 'false'; note: string }[];
  kinds: { promptId: string; run: number; question: string; context: string; kind: string; reviewed: boolean }[];
  appChecks: { promptId: string; question: string; result: string; text: string }[];
}

const VERDICTS = [
  ['open', 'Offen'],
  ['true', 'Stimmt'],
  ['false', 'Stimmt nicht'],
] as const;

const KINDS = [
  ['recommended', 'empfohlen'],
  ['mentioned', 'erwähnt'],
  ['negative', 'kritisch'],
  ['none', 'nicht die Marke gemeint'],
] as const;

export function ReviewForm({ slug, runId, brand, initial, reviewed }: { slug: string; runId: string; brand: string; initial: ReviewData; reviewed: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [data, setData] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);

  // Unsaved input is lost with the page; the browser asks before leaving.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (patch: Partial<ReviewData>) => {
    setData((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const claim = (id: string, patch: Partial<ReviewData['claims'][number]>) => change({ claims: data.claims.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const kind = (index: number, patch: Partial<ReviewData['kinds'][number]>) => change({ kinds: data.kinds.map((k, i) => (i === index ? { ...k, ...patch } : k)) });
  const check = (promptId: string, text: string) => change({ appChecks: data.appChecks.map((c) => (c.promptId === promptId ? { ...c, text } : c)) });

  const save = async (finish: boolean) => {
    setPending(true);
    const result = await saveReview(slug, runId, {
      finish,
      assessment: data.assessment,
      author: data.author,
      app: data.app,
      claims: data.claims.map((c) => ({ id: c.id, verdict: c.verdict, note: c.note })),
      kinds: data.kinds.map((k) => ({ promptId: k.promptId, run: k.run, kind: k.kind, reviewed: k.reviewed })),
      appChecks: data.appChecks.map((c) => ({ promptId: c.promptId, text: c.text })),
    });
    setPending(false);
    if (!result.ok) return toast(result.error, true);
    setDirty(false);
    if (finish) return router.push(`/marken/${slug}?run=${encodeURIComponent(runId)}`);
    toast('Gespeichert.');
    router.refresh();
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void save(false);
  };

  const openClaims = data.claims.filter((c) => c.verdict === 'open').length;

  return (
    <form onSubmit={submit} className="grid gap-10 pb-24">
      <section aria-labelledby="h-review" className="max-w-[75ch]">
        <h2 id="h-review" className="text-xl font-bold">
          Kontrollieren
        </h2>
        <p className="mt-2 text-ink-2">
          Die Messung zählt, sie urteilt nicht. Hier liest ein Mensch gegen: Stimmen die Aussagen über {brand}, hat das Modell die Nennungen richtig eingestuft, sagt die App dasselbe wie die Schnittstelle? Zum Schluss schreibst du die Einschätzung für den Bericht.
          Geh die vier Teile von oben nach unten durch; mit dem Knopf unten rechts schliesst du ab und siehst das Ergebnis. Zwischenspeichern und später weitermachen geht jederzeit.
        </p>
      </section>

      <section aria-labelledby="h-claims" id="aussagen" className="scroll-mt-6">
        <h2 id="h-claims" className="text-lg font-bold">
          1. Aussagen über {brand}
        </h2>
        <p className="mt-1 max-w-[75ch] text-ink-2">
          Was die Antworten als Tatsache über die Marke sagen. Falsche Aussagen kommen mit der Richtigstellung in den Bericht und werden zu einer Empfehlung.
          {data.claims.length > 0 && ` ${openClaims} von ${data.claims.length} sind noch nicht kontrolliert.`}
        </p>
        {data.claims.length === 0 ? (
          <p className="mt-4 text-ink-2">Dieser Lauf enthält keine Aussagen über die Marke. Sie entstehen, wenn eine Antwort die Marke nennt und etwas Prüfbares über sie sagt.</p>
        ) : (
          <ul className="panel mt-5 divide-y divide-line">
            {data.claims.map((c) => (
              <li key={c.id} className="grid gap-x-8 gap-y-3 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                <div>
                  <p className="font-semibold">{c.text}</p>
                  <p className="help mt-1">Aus einer Antwort auf: {c.question}</p>
                </div>
                <div>
                  <fieldset>
                    <legend className="sr-only">Urteil zur Aussage</legend>
                    <div className="flex gap-1 rounded-(--radius-control) bg-sunk p-1 text-sm font-semibold">
                      {VERDICTS.map(([value, label]) => (
                        <label key={value} className={`flex-1 rounded-[6px] px-2 py-1.5 text-center has-focus-visible:outline-2 has-focus-visible:outline-teal-deep ${c.verdict === value ? (value === 'false' ? 'bg-bad text-white' : value === 'true' ? 'bg-good text-white' : 'bg-surface text-ink shadow-sm') : 'text-quiet hover:text-ink'}`}>
                          <input type="radio" className="sr-only" name={`claim-${c.id}`} value={value} checked={c.verdict === value} onChange={() => claim(c.id, { verdict: value })} />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {c.verdict === 'false' && (
                    <div className="mt-2">
                      <label className="label" htmlFor={`note-${c.id}`}>
                        Richtig ist
                      </label>
                      <input id={`note-${c.id}`} className="input" maxLength={400} placeholder="Steht im Bericht neben der falschen Aussage" value={c.note} onChange={(e) => claim(c.id, { note: e.target.value })} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="h-kinds">
        <h2 id="h-kinds" className="text-lg font-bold">
          2. Art der Nennung
        </h2>
        <p className="mt-1 max-w-[75ch] text-ink-2">Ob die Marke empfohlen, nur erwähnt oder kritisch dargestellt wird, hat das Modell in einem zweiten Durchgang eingestuft. Eine Stichprobe von Hand zeigt, ob das stimmt; der Bericht nennt, wie viele geprüft sind.</p>
        {data.kinds.length === 0 ? (
          <p className="mt-4 text-ink-2">In diesem Lauf gibt es keine eingestufte Nennung.</p>
        ) : (
          <ul className="panel mt-5 divide-y divide-line">
            {data.kinds.map((k, i) => (
              <li key={`${k.promptId}-${k.run}`} className="grid gap-x-8 gap-y-3 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
                <div>
                  <p className="font-semibold">
                    {k.question} <span className="font-normal text-quiet">· Antwort {k.run}</span>
                  </p>
                  <p className="mt-1 max-w-[70ch] text-sm text-ink-2">{k.context}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 self-start">
                  <label className="sr-only" htmlFor={`kind-${i}`}>
                    Art der Nennung
                  </label>
                  <select id={`kind-${i}`} className="input w-auto" value={k.kind} onChange={(e) => kind(i, { kind: e.target.value, reviewed: true })}>
                    {KINDS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-teal-deep" checked={k.reviewed} onChange={(e) => kind(i, { reviewed: e.target.checked })} />
                    von Hand geprüft
                  </label>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="app" className="scroll-mt-6">
        <h2 id="app" className="text-lg font-bold">
          3. Abgleich mit der App
        </h2>
        <p className="mt-1 max-w-[75ch] text-ink-2">Gemessen wird über die Schnittstelle. Diese Stichprobe zeigt, ob die App dasselbe sagt: Frage in der App in einem neuen Chat stellen und die ganze Antwort hier einfügen. Der Bericht nennt, wie oft App und Messung übereinstimmen.</p>
        <div className="mt-4 max-w-xs">
          <label className="label" htmlFor="app-name">
            Welche App
          </label>
          <input id="app-name" className="input" maxLength={60} value={data.app} onChange={(e) => change({ app: e.target.value })} />
        </div>
        <ul className="mt-5 grid gap-5">
          {data.appChecks.map((c) => (
            <li key={c.promptId} className="max-w-[75ch]">
              <label className="label" htmlFor={`app-${c.promptId}`}>
                {c.question}
              </label>
              <p className="help mb-1.5">{c.result}</p>
              <textarea id={`app-${c.promptId}`} className="input min-h-24" placeholder="Antwort aus der App einfügen" value={c.text} onChange={(e) => check(c.promptId, e.target.value)} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="h-assessment" id="einschaetzung" className="max-w-[75ch] scroll-mt-6">
        <h2 id="h-assessment" className="text-lg font-bold">
          4. Einschätzung
        </h2>
        <p className="mt-1 text-ink-2">
          Steht im Kundenbericht direkt nach der Zusammenfassung, unter «Was das für {brand} heisst». Was bedeuten die Zahlen für diesen Kunden, und was ist zuerst zu tun? Absätze mit einer Leerzeile trennen.
        </p>
        <label className="sr-only" htmlFor="assessment">
          Einschätzung
        </label>
        <textarea id="assessment" className="input mt-4 min-h-44" maxLength={6000} value={data.assessment} onChange={(e) => change({ assessment: e.target.value })} />
        <div className="mt-3 max-w-xs">
          <label className="label" htmlFor="author">
            Geschrieben von
          </label>
          <input id="author" className="input" maxLength={80} placeholder="Vorname Name" value={data.author} onChange={(e) => change({ author: e.target.value })} />
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-end gap-2.5 px-5 py-3">
          <span className="mr-auto text-sm text-quiet" aria-live="polite">
            {dirty ? 'Ungespeicherte Änderungen' : 'Alles gespeichert'}
          </span>
          <button type="submit" className="btn" disabled={pending || !dirty}>
            Zwischenspeichern
          </button>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => save(true)}>
            {pending ? 'Wird gespeichert …' : reviewed ? 'Speichern und zum Ergebnis' : 'Kontrolle abschliessen und Ergebnis ansehen'}
          </button>
        </div>
      </div>
    </form>
  );
}
