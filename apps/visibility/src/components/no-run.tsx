import Link from 'next/link';

/** What a tab shows before the brand has been measured. */
export function NoRun({ slug, what }: { slug: string; what: string }) {
  return (
    <div className="max-w-2xl">
      <h2 className="text-xl font-bold">Noch nicht gemessen</h2>
      <p className="mt-2 text-ink-2">
        {what} Dafür braucht es einen ersten Lauf: Du startest ihn im Schritt <Link href={`/marken/${slug}/messen`}>Messen</Link>.
      </p>
    </div>
  );
}
