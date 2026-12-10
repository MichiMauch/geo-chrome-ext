import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="max-w-xl pt-6">
      <h1 className="text-2xl font-bold">Diese Seite gibt es nicht</h1>
      <p className="mt-2 text-ink-2">Die Marke wurde vielleicht umbenannt, oder die Adresse stimmt nicht.</p>
      <Link href="/" className="btn btn-primary mt-5">
        Zu den Marken
      </Link>
    </div>
  );
}
