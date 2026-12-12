import Link from 'next/link';
import { DEFAULT_RECALL_RUNS, DEFAULT_RUNS } from '@core/visibility';
import { BrandForm } from '@/components/brand-form';

export const metadata = { title: 'Neue Marke' };

export default function NewBrand() {
  return (
    <>
      <p className="text-sm">
        <Link href="/">Marken</Link>
      </p>
      <h1 className="mt-1 text-2xl font-bold">Neue Marke</h1>
      <p className="mt-1 mb-7 max-w-[65ch] text-ink-2">Gib den Namen oder die Website ein. Claude recherchiert die Marke und schlägt Zielgruppen, Fragen und Mitbewerber vor. Danach liest du den Vorschlag durch und legst die Marke an.</p>
      <BrandForm slug={null} hasRuns={false} initial={{ name: '', aliases: '', domains: '', country: 'CH', runs: DEFAULT_RUNS, recallRuns: DEFAULT_RECALL_RUNS, audiences: [], prompts: [], competitors: [] }} />
    </>
  );
}
