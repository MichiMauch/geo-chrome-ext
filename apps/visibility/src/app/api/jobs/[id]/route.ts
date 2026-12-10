// The state of a job, polled by the page that follows it.
import { NextResponse } from 'next/server';
import { jobOf } from '@/lib/jobs';
import { currentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  const job = jobOf((await params).id);
  // Unknown after a restart of the server: the page reloads and finds what was saved.
  if (!job) return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 });
  const { startedBy: _startedBy, ...state } = job;
  return NextResponse.json(state, { headers: { 'cache-control': 'no-store' } });
}
