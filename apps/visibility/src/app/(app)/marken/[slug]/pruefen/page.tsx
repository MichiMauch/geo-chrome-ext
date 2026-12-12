import { claimsOf, firstMention } from '@core/visibility';
import { samplePrompts } from '@core/visibility-forms';
import { stripMarkdown } from '@core/markdown';
import { NoRun } from '@/components/no-run';
import { ReviewForm, type ReviewData } from '@/components/review-form';
import { loadBrand, pickRun } from '@/lib/load';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ run?: string | string[] }> };

export default async function Review({ params, searchParams }: Props) {
  const { slug, runs } = await loadBrand((await params).slug);
  const { current } = pickRun(runs, (await searchParams).run);
  if (!current) return <NoRun slug={slug} what="Hier kontrollierst du, was die Antworten über die Marke behaupten, und schreibst die Einschätzung für den Bericht." />;
  const s = current.snapshot;
  const checks = new Map((s.appChecks ?? []).map((c) => [c.promptId, c]));
  const initial: ReviewData = {
    assessment: s.assessment?.text ?? '',
    author: s.assessment?.author ?? '',
    app: s.appChecks?.[0]?.app ?? 'Claude-App',
    claims: claimsOf(s).map((c) => ({ id: c.id, text: c.text, question: c.question, verdict: c.review.verdict, note: c.review.note ?? '' })),
    kinds: s.prompts.flatMap((p) =>
      p.answers
        .filter((a) => !a.error && a.brandRank != null && a.kinds)
        .map((a) => {
          const text = stripMarkdown(a.text ?? '');
          const at = Math.max(0, firstMention(text, s.brand));
          return {
            promptId: p.id,
            run: a.run,
            question: p.text,
            context: `${at > 160 ? '… ' : ''}${text.slice(Math.max(0, at - 160), at + 320)}${at + 320 < text.length ? ' …' : ''}`,
            kind: a.brandKind ?? 'mentioned',
            reviewed: Boolean(a.kindReviewed),
          };
        })
    ),
    appChecks: samplePrompts(s).map((p) => {
      const check = checks.get(p.id);
      const mostly = p.mentioned * 2 >= p.answered;
      return {
        promptId: p.id,
        question: p.text,
        result: check
          ? `In der App ${check.brandMentioned ? 'genannt' : 'nicht genannt'}; die Messung sagt ${p.mentioned} von ${p.answered}: ${check.brandMentioned === mostly ? 'stimmt überein' : 'weicht ab'}.`
          : `Messung: ${s.brand.name} in ${p.mentioned} von ${p.answered} Antworten genannt.`,
        text: check?.text ?? '',
      };
    }),
  };
  // A new key when the run changes, so that the form starts from that run's state.
  return <ReviewForm key={`${current.id}-${JSON.stringify(s.claimReviews ?? {}).length}-${s.assessment?.updatedAt ?? ''}`} slug={slug} runId={current.id} brand={s.brand.name} initial={initial} />;
}
