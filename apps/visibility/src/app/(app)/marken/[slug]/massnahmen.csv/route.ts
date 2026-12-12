// The catalogue of measures for a spreadsheet: one row per page and measure.
import { measuresCsv } from '@core/visibility-evidence';
import { RUN_RE, SLUG_RE } from '@core/visibility-forms';
import { currentUser } from '@/lib/session';
import { store } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!(await currentUser())) return new Response('Nicht angemeldet', { status: 401 });
  const { slug } = await params;
  const wanted = new URL(request.url).searchParams.get('run');
  if (!SLUG_RE.test(slug) || (wanted !== null && !RUN_RE.test(wanted))) return new Response('Nicht gefunden', { status: 404 });
  const runs = await store().listRuns(slug);
  const run = wanted ? runs.find((r) => r.id === wanted) : runs.at(-1);
  if (!run) return new Response('Messung nicht gefunden', { status: 404 });
  // The BOM lets Excel read the umlauts.
  return new Response(`﻿${measuresCsv(run.snapshot)}`, {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="massnahmen-${slug}.csv"`, 'cache-control': 'no-store' },
  });
}
