'use client';

// The assessment for the customer report. Claude proposes it from the figures
// of the measurement; it enters the report only when a person adopts it.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { draftAssessment, saveAssessment } from '@/app/actions';
import { useToast } from './toast';

export function AssessmentBox({ slug, runId, saved, draft }: { slug: string; runId: string; saved: { text: string; author: string } | null; draft: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(!saved);
  const [text, setText] = useState(saved?.text ?? draft ?? '');
  const [author, setAuthor] = useState(saved?.author ?? '');
  const [pending, setPending] = useState<'draft' | 'save' | null>(null);

  const propose = async () => {
    setPending('draft');
    const result = await draftAssessment(slug, runId);
    setPending(null);
    if (!result.ok) return toast(result.error, true);
    setText(result.text);
    setEditing(true);
  };

  const save = async () => {
    setPending('save');
    const result = await saveAssessment(slug, runId, { text, author });
    setPending(null);
    if (!result.ok) return toast(result.error, true);
    toast(text.trim() ? 'Die Einschätzung steht im Kundenbericht.' : 'Die Einschätzung ist aus dem Bericht entfernt.');
    setEditing(!text.trim());
    router.refresh();
  };

  return (
    <section aria-labelledby="h-assessment" className="panel p-5">
      <h2 id="h-assessment" className="text-lg font-bold">
        Einschätzung für den Bericht
      </h2>
      {!editing && saved ? (
        <>
          <div className="mt-2 grid max-w-[75ch] gap-2 text-ink-2">
            {saved.text.split(/\n\s*\n/).map((par, i) => (
              <p key={i}>{par}</p>
            ))}
          </div>
          <p className="help mt-2">Steht so im Kundenbericht{saved.author ? `, gezeichnet von ${saved.author}` : ''}.</p>
          <button type="button" className="btn btn-small mt-3" onClick={() => setEditing(true)}>
            Bearbeiten
          </button>
        </>
      ) : !text && !saved ? (
        <>
          <p className="mt-1 max-w-[70ch] text-ink-2">Was die Zahlen für diesen Kunden heissen und was zuerst zu tun ist. Claude schreibt einen Vorschlag aus den Zahlen dieser Messung; du passt ihn an.</p>
          <button type="button" className="btn btn-primary mt-4" disabled={pending !== null} onClick={propose}>
            {pending === 'draft' ? 'Claude schreibt …' : 'Vorschlag schreiben lassen'}
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 max-w-[70ch] text-ink-2">
            {saved ? 'Text anpassen und speichern.' : 'Vorschlag von Claude, geschrieben aus den Zahlen dieser Messung. Lies ihn durch und passe ihn an. Erst wenn du ihn übernimmst, steht er im Kundenbericht.'}
          </p>
          <label className="sr-only" htmlFor="assessment">
            Einschätzung
          </label>
          <textarea id="assessment" className="input mt-3 min-h-44 max-w-[80ch]" maxLength={6000} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-3 flex flex-wrap items-end gap-2.5">
            <div className="w-full max-w-xs">
              <label className="label" htmlFor="assessment-author">
                Dein Name (steht unter dem Text)
              </label>
              <input id="assessment-author" className="input" maxLength={80} placeholder="Vorname Name" value={author} onChange={(e) => setAuthor(e.target.value)} />
            </div>
            <button type="button" className="btn btn-primary" disabled={pending !== null} onClick={save}>
              {pending === 'save' ? 'Wird gespeichert …' : saved ? 'Speichern' : 'In den Bericht übernehmen'}
            </button>
            <button type="button" className="btn" disabled={pending !== null} onClick={propose}>
              {pending === 'draft' ? 'Claude schreibt …' : 'Neuen Vorschlag schreiben'}
            </button>
            {saved && (
              <button type="button" className="btn btn-quiet" disabled={pending !== null} onClick={() => { setText(saved.text); setEditing(false); }}>
                Abbrechen
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
