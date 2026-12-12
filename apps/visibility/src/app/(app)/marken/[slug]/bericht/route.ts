// The report a customer receives, as its own document (NETNODE design,
// printable as a PDF). Generated in cli/visibility-client-report.ts.
import { generateClientReport } from '@core/visibility-client-report';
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
  const index = wanted ? runs.findIndex((r) => r.id === wanted) : runs.length - 1;
  if (index < 0) return new Response('Messung nicht gefunden', { status: 404 });
  return new Response(generateClientReport(runs[index].snapshot, { previous: runs[index - 1]?.snapshot }), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'unsafe-inline'" },
  });
}
