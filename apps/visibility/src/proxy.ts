// First gate: nothing but the login page is reachable without a session.
// Pages, actions and route handlers check again (lib/session.ts); this only
// spares them the request.
import { NextResponse, type NextRequest } from 'next/server';
import { allowedEmail, auth, loginConfigured } from '@/auth';
import { isLocalRequest } from '@/lib/session-host';

const open = (path: string) => path === '/anmelden' || path.startsWith('/api/auth/');

export default async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (!loginConfigured) {
    return isLocalRequest(request.headers) ? NextResponse.next() : new NextResponse('Anmeldung ist nicht eingerichtet.', { status: 503 });
  }
  if (open(path)) return NextResponse.next();
  const session = await auth();
  if (allowedEmail(session?.user?.email)) return NextResponse.next();
  if (path.startsWith('/api/')) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  return NextResponse.redirect(new URL('/anmelden', request.url));
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'] };
