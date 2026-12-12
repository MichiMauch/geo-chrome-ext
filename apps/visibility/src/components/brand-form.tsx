'use client';

// A brand with its questions, audiences and competitors. New brands start
// with the interview: Claude researches the brand, a person settles audiences
// and topics, Claude writes the questions. Nothing is stored before "Speichern".
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { researchBrand, saveBrand, writeQuestions } from '@/app/actions';
import { CheckIcon, PlusIcon, TrashIcon } from './icons';
import { useToast } from './toast';

interface Named {
  name: string;
  description: string;
}
interface Pick extends Named {
  on: boolean;
}
interface Question {
  text: string;
  topic: string;
  source: string;
  audience: string;
}
interface Competitor {
  name: string;
  domains: string;
  aliases: string;
}
export interface BrandFormData {
  name: string;
  aliases: string;
  domains: string;
  country: string;
  runs: number;
  recallRuns: number;
  audiences: Named[];
  prompts: Question[];
  competitors: Competitor[];
}

const split = (value: string) =>
  value
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-quiet btn-small text-quiet hover:text-bad" aria-label={label} title={label} onClick={onClick}>
      <TrashIcon />
    </button>
  );
}

function Picks({ legend, hint, items, onChange, addLabel, namePlaceholder }: { legend: string; hint: string; items: Pick[]; onChange: (items: Pick[]) => void; addLabel: string; namePlaceholder: string }) {
  const id = useId();
  const set = (i: number, patch: Partial<Pick>) => onChange(items.map((item, at) => (at === i ? { ...item, ...patch } : item)));
  return (
    <fieldset>
      <legend className="font-semibold">{legend}</legend>
      <p className="help">{hint}</p>
      <ul className="mt-3 grid gap-2">
        {items.map((item, i) => (
          <li key={i} className={`grid grid-cols-[1.25rem_1fr] gap-x-3 rounded-(--radius-control) border p-3 transition-colors ${item.on ? 'border-teal-deep/40 bg-teal-wash/50' : 'border-line bg-surface'}`}>
            <input type="checkbox" className="mt-2.5 size-4 accent-teal-deep" checked={item.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label={`${item.name || namePlaceholder} verwenden`} />
            <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_1fr]">
              <input className="input font-semibold" aria-label="Name" placeholder={namePlaceholder} value={item.name} maxLength={60} onChange={(e) => set(i, { name: e.target.value })} />
              <input className="input" aria-label="Beschreibung" placeholder="Beschreibung" value={item.description} maxLength={240} onChange={(e) => set(i, { description: e.target.value })} />
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-small mt-2" onClick={() => onChange([...items, { name: '', description: '', on: true }])} id={id}>
        <PlusIcon /> {addLabel}
      </button>
    </fieldset>
  );
}

export function BrandForm({ slug, initial, hasRuns }: { slug: string | null; initial: BrandFormData; hasRuns: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // The interview.
  const [stage, setStage] = useState<'start' | 'researching' | 'choose' | 'writing' | 'done'>('start');
  const [input, setInput] = useState(initial.domains.split(',')[0]?.trim() || initial.name);
  const [queries, setQueries] = useState('');
  const [summary, setSummary] = useState('');
  const [audiencePicks, setAudiencePicks] = useState<Pick[]>([]);
  const [topicPicks, setTopicPicks] = useState<Pick[]>([]);
  const [written, setWritten] = useState(0);
  // Audiences and questions appear once: in the interview while it runs,
  // in the form once it has delivered or when someone fills them in by hand.
  const [interviewOpen, setInterviewOpen] = useState(slug === null);
  const [byHand, setByHand] = useState(false);
  // True while the questions are written straight after the research, with the proposed selection.
  const [auto, setAuto] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const change = (patch: Partial<BrandFormData>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };
  const setQuestion = (i: number, patch: Partial<Question>) => change({ prompts: form.prompts.map((p, at) => (at === i ? { ...p, ...patch } : p)) });
  const setAudience = (i: number, patch: Partial<Named>) => change({ audiences: form.audiences.map((a, at) => (at === i ? { ...a, ...patch } : a)) });
  const setCompetitor = (i: number, patch: Partial<Competitor>) => change({ competitors: form.competitors.map((c, at) => (at === i ? { ...c, ...patch } : c)) });

  const research = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!input.trim()) return toast('Bitte den Namen oder die Website der Marke eingeben.', true);
    setStage('researching');
    const result = await researchBrand(input, queries);
    if (!result.ok) {
      setStage('start');
      return toast(result.error, true);
    }
    const s = result.suggestion;
    const brand = { name: form.name || s.name, aliases: form.aliases || s.aliases.join(', '), domains: form.domains || s.domains.join(', '), country: form.country || s.country };
    change({
      ...brand,
      competitors: form.competitors.length ? form.competitors : s.competitors.map((c) => ({ name: c.name, domains: c.domains.join(', '), aliases: c.aliases.join(', ') })),
    });
    setSummary(s.summary);
    const audiences = s.audiences.map((a, i) => ({ ...a, on: i < 3 }));
    setAudiencePicks(audiences);
    setTopicPicks(s.topics.map((t) => ({ ...t, on: true })));
    // The questions follow at once, for the proposed selection; it can be changed afterwards.
    setAuto(true);
    await write(brand, s.summary, audiences.filter((a) => a.on && a.name.trim()), s.topics.filter((t) => t.name.trim()));
    setAuto(false);
  };

  const chosenAudiences = audiencePicks.filter((a) => a.on && a.name.trim());
  const chosenTopics = topicPicks.filter((t) => t.on && t.name.trim());

  const write = async (brand: { name: string; aliases: string; domains: string; country: string }, brandSummary: string, audiences: Named[], topics: Named[]) => {
    if (!brand.name.trim()) {
      setStage('choose');
      return toast('Bitte unten zuerst den Namen der Marke eintragen.', true);
    }
    if (!audiences.length || !topics.length) return setStage('choose');
    setStage('writing');
    const result = await writeQuestions({
      name: brand.name,
      aliases: split(brand.aliases),
      domains: split(brand.domains),
      country: brand.country,
      summary: brandSummary,
      audiences: audiences.map(({ name, description }) => ({ name, description })),
      topics: topics.map(({ name, description }) => ({ name, description })),
      queries,
    });
    if (!result.ok) {
      setStage('choose');
      return toast(result.error, true);
    }
    change({ prompts: result.prompts.map((p) => ({ text: p.text, topic: p.topic, source: p.source, audience: p.audience })), audiences: result.audiences });
    setWritten(result.prompts.length);
    setStage('done');
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.prompts.some((p) => p.text.trim())) return toast(showLists ? 'Die Marke braucht mindestens eine Frage.' : 'Die Marke braucht mindestens eine Frage. Zuerst das Interview abschliessen oder die Fragen von Hand eintragen.', true);
    setSaving(true);
    const result = await saveBrand(slug, {
      name: form.name,
      aliases: split(form.aliases),
      domains: split(form.domains),
      country: form.country,
      runs: form.runs,
      recallRuns: form.recallRuns,
      audiences: form.audiences.filter((a) => a.name.trim()),
      prompts: form.prompts.filter((p) => p.text.trim()),
      competitors: form.competitors.filter((c) => c.name.trim()).map((c) => ({ name: c.name, domains: split(c.domains), aliases: split(c.aliases) })),
    });
    setSaving(false);
    if (!result.ok) return toast(result.error, true);
    setDirty(false);
    toast(slug ? 'Gespeichert.' : 'Marke angelegt. Als Nächstes: messen.');
    if (slug && hasRuns) router.refresh();
    else router.push(`/marken/${result.slug}/messen`);
  };

  const audienceNames = form.audiences.map((a) => a.name.trim()).filter(Boolean);
  const busy = stage === 'researching' || stage === 'writing';
  const showLists = byHand || stage === 'done' || !interviewOpen;

  const interview = (
    <section aria-labelledby="h-interview" className="panel p-5 sm:p-6">
      <h2 id="h-interview" className="text-lg font-bold">
        {slug ? 'Fragen im Interview neu erarbeiten' : 'Interview: von der Marke zu den Fragen'}
      </h2>
      <ol className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {[
          ['Claude recherchiert die Marke', stage !== 'start' && stage !== 'researching'],
          ['Claude schreibt die Fragen', stage === 'done'],
          ['Du prüfst Zielgruppen und Fragen', stage === 'done' && !dirty],
        ].map(([label, done], i) => (
          <li key={label as string} className={`flex items-center gap-2 ${done ? 'text-good' : 'text-ink-2'}`}>
            <span className={`num flex size-5 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-good text-white' : 'bg-sunk'}`}>{done ? <CheckIcon width={11} height={11} strokeWidth={2.4} /> : i + 1}</span>
            {label as string}
          </li>
        ))}
      </ol>
      {slug && hasRuns && <p className="mt-3 rounded-(--radius-control) bg-warn-wash px-3.5 py-2.5 text-sm">Neue Fragen ersetzen die bestehenden. Ein Lauf mit anderen Fragen ist mit den bisherigen Läufen nicht mehr vergleichbar.</p>}

      {(stage === 'start' || stage === 'researching') && (
        <form onSubmit={research} className="mt-5 grid max-w-2xl gap-4">
          <div>
            <label className="label" htmlFor="iv-input">
              Marke oder Website
            </label>
            <div className="flex flex-wrap gap-2.5">
              <input id="iv-input" className="input min-w-0 flex-1" type="text" autoComplete="off" maxLength={200} placeholder="acme.ch" value={input} onChange={(e) => setInput(e.target.value)} disabled={busy} />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {stage === 'researching' ? 'Claude recherchiert …' : 'Recherchieren'}
              </button>
            </div>
            <p className="help mt-1.5" aria-live="polite">
              {stage === 'researching' ? 'Das dauert rund eine Minute, danach schreibt Claude gleich die Fragen. Die Seite bitte offen lassen.' : 'Name oder Adresse genügt, ohne https://. Claude recherchiert die Marke und schreibt die Fragen; das kostet wenige Rappen.'}
            </p>
          </div>
          <details>
            <summary className="text-sm font-semibold text-teal-deep">Suchanfragen aus der Search Console beilegen (freiwillig)</summary>
            <label className="sr-only" htmlFor="iv-queries">
              Suchanfragen
            </label>
            <textarea id="iv-queries" className="input mt-2 min-h-24" placeholder={'drupal agentur schweiz\nheadless cms kosten'} value={queries} onChange={(e) => setQueries(e.target.value)} disabled={busy} />
            <p className="help mt-1">Eine pro Zeile, oder den Export einfügen. Die Fragen stützen sich dann auf das, was Leute wirklich suchen, und sind im Bericht so ausgewiesen.</p>
          </details>
          {!slug && !byHand && (
            <button type="button" className="btn btn-quiet btn-small w-fit" disabled={busy} onClick={() => setByHand(true)}>
              Ohne Interview: Zielgruppen und Fragen von Hand eintragen
            </button>
          )}
        </form>
      )}

      {stage === 'writing' && auto && (
        <p className="mt-5 text-ink-2" aria-live="polite">
          <strong className="text-ink">Recherche fertig.</strong> Claude schreibt jetzt die Fragen für die vorgeschlagenen Zielgruppen. Das dauert rund eine halbe Minute.
        </p>
      )}

      {(stage === 'choose' || (stage === 'writing' && !auto)) && (
        <div className="mt-5 grid gap-6">
          <div className="max-w-[75ch]">
            <label className="label" htmlFor="iv-summary">
              So versteht Claude die Marke
            </label>
            <textarea id="iv-summary" className="input min-h-20" maxLength={800} value={summary} onChange={(e) => setSummary(e.target.value)} />
            <p className="help mt-1">Stimmt etwas nicht, hier korrigieren: Die Fragen stützen sich darauf.</p>
          </div>
          <Picks legend="Wen will die Marke erreichen?" hint="Vorschläge aus der Recherche. Abwählen, was nicht passt, Namen und Beschreibung anpassen, eigene ergänzen. Zwei bis vier Zielgruppen sind ein guter Umfang." items={audiencePicks} onChange={setAudiencePicks} addLabel="Zielgruppe hinzufügen" namePlaceholder="Zielgruppe" />
          <Picks legend="Wofür soll sie gefunden werden?" hint="Pro Zielgruppe wählt Claude die zwei bis drei Themen, die für sie am meisten zählen." items={topicPicks} onChange={setTopicPicks} addLabel="Thema hinzufügen" namePlaceholder="Thema" />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" disabled={busy || !chosenAudiences.length || !chosenTopics.length} onClick={() => write(form, summary, chosenAudiences, chosenTopics)}>
              {stage === 'writing' ? 'Claude schreibt die Fragen …' : written ? 'Fragen neu schreiben' : 'Fragen schreiben'}
            </button>
            <span className="help" aria-live="polite">
              {stage === 'writing' ? 'Das dauert rund eine halbe Minute.' : `${chosenAudiences.length} Zielgruppen und ${chosenTopics.length} Themen gewählt.`}
            </span>
          </div>
        </div>
      )}

      {stage === 'done' && (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <p className="text-ink-2">
            <strong className="text-ink">{written} Fragen geschrieben.</strong> Sie stehen mit den Zielgruppen unten im Formular. Bitte durchlesen, anpassen und speichern.
          </p>
          <button type="button" className="btn btn-small" onClick={() => setStage('choose')}>
            Andere Zielgruppen oder Themen wählen
          </button>
        </div>
      )}
    </section>
  );

  return (
    <div className="grid gap-8 pb-24">
      {slug ? (
        <div>
          <button type="button" className="btn w-fit" aria-expanded={interviewOpen} disabled={busy} onClick={() => setInterviewOpen((open) => !open)}>
            {interviewOpen ? 'Interview schliessen' : 'Fragen im Interview neu erarbeiten'}
          </button>
          {interviewOpen && <div className="mt-4">{interview}</div>}
        </div>
      ) : (
        interview
      )}

      <form onSubmit={save} className="grid gap-10" id="brand-form">
        <section aria-labelledby="h-brand" className="grid max-w-3xl gap-4">
          <h2 id="h-brand" className="text-lg font-bold">
            Marke
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="f-name">
                Name
              </label>
              <input id="f-name" className="input" required maxLength={120} placeholder="Acme" value={form.name} onChange={(e) => change({ name: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="f-aliases">
                Weitere Schreibweisen
              </label>
              <input id="f-aliases" className="input" placeholder="Acme AG, Acme Schweiz" value={form.aliases} onChange={(e) => change({ aliases: e.target.value })} />
              <p className="help mt-1">Mit Komma getrennt. Zählen ebenfalls als Nennung.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <div>
              <label className="label" htmlFor="f-domains">
                Websites der Marke
              </label>
              <input id="f-domains" className="input" type="text" placeholder="acme.ch, acme-shop.ch" value={form.domains} onChange={(e) => change({ domains: e.target.value })} />
              <p className="help mt-1">Mit Komma getrennt, ohne https://. Subdomains zählen mit. Ohne Website lässt sich nur messen, ob die Marke genannt wird, nicht ob sie gefunden und zitiert wird.</p>
            </div>
            <div>
              <label className="label" htmlFor="f-country">
                Land der Suche
              </label>
              <input id="f-country" className="input uppercase" maxLength={2} placeholder="CH" value={form.country} onChange={(e) => change({ country: e.target.value })} />
              <p className="help mt-1">Zwei Buchstaben.</p>
            </div>
          </div>
        </section>

        {showLists && (
          <>
            <section aria-labelledby="h-aud">
              <h2 id="h-aud" className="text-lg font-bold">
                Zielgruppen
              </h2>
              <p className="help max-w-[70ch]">Wen die Marke erreichen will. Der Bericht zeigt die Sichtbarkeit pro Zielgruppe; die Beschreibung steht im Bericht.</p>
              <ul className="mt-3 grid max-w-4xl gap-2">
                {form.audiences.map((a, i) => (
                  <li key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,14rem)_1fr_auto]">
                    <input className="input font-semibold" aria-label="Name der Zielgruppe" placeholder="Medien" maxLength={60} value={a.name} onChange={(e) => setAudience(i, { name: e.target.value })} />
                    <input className="input col-start-1 row-start-2 sm:col-start-2 sm:row-start-1" aria-label="Beschreibung der Zielgruppe" placeholder="Journalistinnen, die unter Zeitdruck belegbare Zahlen suchen" maxLength={240} value={a.description} onChange={(e) => setAudience(i, { description: e.target.value })} />
                    <RemoveButton label={`Zielgruppe ${a.name || i + 1} entfernen`} onClick={() => change({ audiences: form.audiences.filter((_, at) => at !== i) })} />
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-small mt-2" onClick={() => change({ audiences: [...form.audiences, { name: '', description: '' }] })}>
                <PlusIcon /> Zielgruppe hinzufügen
              </button>
            </section>

            <section aria-labelledby="h-q">
              <h2 id="h-q" className="text-lg font-bold">
                Fragen <span className="num font-normal text-quiet">{form.prompts.filter((p) => p.text.trim()).length}</span>
              </h2>
              <p className="help max-w-[75ch]">
                So, wie eine Kundin sie einem KI-Assistenten stellen würde, ohne die Marke zu nennen. Zwei bis drei Formulierungen pro Thema zeigen, ob ein Ergebnis hält. Ab zehn Fragen trägt das Ergebnis.
              </p>
              <ul className="mt-3 grid gap-2.5">
                {form.prompts.map((p, i) => (
                  <li key={i} className="panel grid grid-cols-[1fr_auto] gap-x-2 gap-y-2 p-3">
                    <div className="grid gap-2">
                      <textarea className="input min-h-[2.75rem] font-medium" rows={1} aria-label={`Frage ${i + 1}`} placeholder="Welche Agenturen in der Schweiz bauen Websites mit Drupal?" value={p.text} onChange={(e) => setQuestion(i, { text: e.target.value })} />
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input className="input" aria-label={`Thema der Frage ${i + 1}`} placeholder="Thema" maxLength={60} value={p.topic} onChange={(e) => setQuestion(i, { topic: e.target.value })} />
                        <select className="input" aria-label={`Zielgruppe der Frage ${i + 1}`} value={p.audience} onChange={(e) => setQuestion(i, { audience: e.target.value })}>
                          <option value="">Keine Zielgruppe</option>
                          {[...new Set([...audienceNames, ...(p.audience ? [p.audience] : [])])].map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                        <input className="input" aria-label={`Herkunft der Frage ${i + 1}`} placeholder="Herkunft, z. B. Search Console" maxLength={60} list="sources" value={p.source} onChange={(e) => setQuestion(i, { source: e.target.value })} />
                      </div>
                    </div>
                    <RemoveButton label={`Frage ${i + 1} entfernen`} onClick={() => change({ prompts: form.prompts.filter((_, at) => at !== i) })} />
                  </li>
                ))}
              </ul>
              <datalist id="sources">
                {['Search Console', 'Kundenanfrage', 'Site-Suche', 'Recherche'].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <button type="button" className="btn btn-small mt-2.5" onClick={() => change({ prompts: [...form.prompts, { text: '', topic: '', source: '', audience: '' }] })}>
                <PlusIcon /> Frage hinzufügen
              </button>
            </section>
          </>
        )}

        <section aria-labelledby="h-comp">
          <h2 id="h-comp" className="text-lg font-bold">
            Mitbewerber
          </h2>
          <p className="help max-w-[70ch]">Marken, die in denselben Antworten vorkommen können. Sie werden mitgezählt, damit der Bericht den Vergleich zeigt.</p>
          <ul className="mt-3 grid max-w-5xl gap-2">
            {form.competitors.map((c, i) => (
              <li key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[minmax(0,13rem)_1fr_1fr_auto]">
                <input className="input font-semibold" aria-label="Name des Mitbewerbers" placeholder="Globex" maxLength={80} value={c.name} onChange={(e) => setCompetitor(i, { name: e.target.value })} />
                <input className="input col-start-1 sm:col-start-auto" type="text" aria-label={`Websites von ${c.name || 'Mitbewerber'}`} placeholder="globex.ch, globex.com" value={c.domains} onChange={(e) => setCompetitor(i, { domains: e.target.value })} />
                <input className="input col-start-1 sm:col-start-auto" aria-label={`Weitere Schreibweisen von ${c.name || 'Mitbewerber'}`} placeholder="Weitere Schreibweisen" value={c.aliases} onChange={(e) => setCompetitor(i, { aliases: e.target.value })} />
                <div className="col-start-2 row-start-1 sm:col-start-auto">
                  <RemoveButton label={`${c.name || 'Mitbewerber'} entfernen`} onClick={() => change({ competitors: form.competitors.filter((_, at) => at !== i) })} />
                </div>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-small mt-2" onClick={() => change({ competitors: [...form.competitors, { name: '', domains: '', aliases: '' }] })}>
            <PlusIcon /> Mitbewerber hinzufügen
          </button>
        </section>

        <section aria-labelledby="h-runs" className="max-w-3xl">
          <h2 id="h-runs" className="text-lg font-bold">
            Umfang eines Laufs
          </h2>
          <p className="help">Der Vorschlag beim Start eines Laufs; dort lässt er sich noch ändern.</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="f-runs">
                Antworten pro Frage mit Websuche
              </label>
              <input id="f-runs" className="input num" type="number" min={1} max={20} required value={Number.isNaN(form.runs) ? '' : form.runs} onChange={(e) => change({ runs: e.target.valueAsNumber })} />
              <p className="help mt-1">Antworten schwanken. Fünf pro Welle sind ein guter Wert.</p>
            </div>
            <div>
              <label className="label" htmlFor="f-recall">
                Antworten pro Frage ohne Websuche
              </label>
              <input id="f-recall" className="input num" type="number" min={0} max={20} required value={Number.isNaN(form.recallRuns) ? '' : form.recallRuns} onChange={(e) => change({ recallRuns: e.target.valueAsNumber })} />
              <p className="help mt-1">Zeigt, was das Modell von sich aus über die Marke weiss. 0 schaltet es aus.</p>
            </div>
          </div>
        </section>

        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-end gap-2.5 px-5 py-3">
            <span className="mr-auto text-sm text-quiet" aria-live="polite">
              {dirty ? 'Ungespeicherte Änderungen' : slug ? 'Alles gespeichert' : 'Noch nicht gespeichert'}
            </span>
            <Link className="btn" href={slug ? `/marken/${slug}` : '/'}>
              Abbrechen
            </Link>
            <button type="submit" className="btn btn-primary" disabled={saving || busy || (Boolean(slug) && !dirty)}>
              {saving ? 'Wird gespeichert …' : !slug ? 'Marke anlegen und weiter' : hasRuns ? 'Speichern' : 'Speichern und weiter'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
