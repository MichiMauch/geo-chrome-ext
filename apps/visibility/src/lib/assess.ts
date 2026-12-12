// The proposal for the assessment: the facts of a run, handed to Claude, and
// the draft stored with the run. It enters the customer report only when a
// person adopts it.
import 'server-only';
import { audiencesOf, claimsOf, daysOf, percent, type VisibilitySnapshot } from '@core/visibility';
import { recommendationsOf, summaryOf } from '@core/visibility-client-report';
import { assessor } from './engine';
import { store } from './store';

/** What the draft may rest on: the sentences and figures the report itself derives from the run. */
export function factsOf(s: VisibilitySnapshot): string {
  const mentions = Object.entries(s.summary.mentions)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `- ${name}: ${percent(n, s.summary.answers) ?? 0} %`);
  const audiences = audiencesOf(s).map((a) => `- ${a.audience}: genannt in ${a.mentioned ? `${a.mentioned.share} %` : 'keiner'} der Antworten`);
  const wrong = claimsOf(s)
    .filter((c) => c.review.verdict === 'false')
    .map((c) => `- Falsch: «${c.text}»${c.review.note ? ` Richtig ist: ${c.review.note}` : ''}`);
  const crawlers = s.evidence?.crawlers ? { open: 'KI-Crawler sind auf der Website zugelassen.', blocked: 'KI-Crawler sind auf der Website eingeschränkt.', unknown: '' }[s.evidence.crawlers.status] : '';
  return [
    `Marke: ${s.brand.name}${s.brand.domains?.length ? ` (${s.brand.domains.join(', ')})` : ''}`,
    `Umfang: ${s.summary.answers} Antworten auf ${s.prompts.length} Fragen, erhoben an ${daysOf(s).length === 1 ? 'einem Tag' : `${daysOf(s).length} Tagen`}.`,
    `Ergebnis in Sätzen:\n${summaryOf(s)
      .map((line) => `- ${line}`)
      .join('\n')}`,
    mentions.length > 1 ? `Anteil der Antworten, die eine Marke nennen:\n${mentions.join('\n')}` : '',
    audiences.length ? `Nach Zielgruppe:\n${audiences.join('\n')}` : '',
    crawlers,
    wrong.length ? `Aussagen der Antworten über die Marke, die nicht stimmen:\n${wrong.join('\n')}` : '',
    `Empfehlungen, die der Bericht ableitet (wichtigste zuerst):\n${
      recommendationsOf(s)
        .slice(0, 5)
        .map((r) => `- ${r.title}: ${r.text}`)
        .join('\n') || '- keine'
    }`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Writes the draft for a run and stores it. Returns the text. */
export async function draftFor(slug: string, runId: string): Promise<string> {
  const run = (await store().listRuns(slug)).find((r) => r.id === runId);
  if (!run) throw new Error('Messung nicht gefunden');
  const draft = await assessor()(factsOf(run.snapshot));
  // The run may have changed while Claude wrote: the draft goes into its current state.
  const current = (await store().listRuns(slug)).find((r) => r.id === runId) ?? run;
  await store().saveRun(slug, runId, { ...current.snapshot, assessmentDraft: { text: draft.text, model: draft.model, createdAt: new Date().toISOString() } });
  return draft.text;
}
