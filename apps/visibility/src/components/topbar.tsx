import Image from 'next/image';
import Link from 'next/link';
import { signOut } from '@/auth';
import type { User } from '@/lib/session';

export function Topbar({ user, demo = false }: { user: User; demo?: boolean }) {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-[1180px] items-center gap-4 px-5">
        <Link href="/" className="flex items-center gap-2.5 text-ink no-underline hover:text-ink">
          <Image src="/mark.png" alt="" width={26} height={26} unoptimized />
          <span className="font-bold tracking-tight">KI-Sichtbarkeit</span>
          <span className="hidden text-sm text-quiet sm:inline">Paul AI GEO Analyzer</span>
        </Link>
        <div className="ml-auto flex items-center gap-3 text-sm">
          {demo && (
            <span className="tag tag-warn" title="Alle Antworten sind erfunden und kosten nichts. Gestartet mit npm run dev:demo.">
              Testmodus: simulierte Antworten
            </span>
          )}
          {user.local ? (
            <span className="tag tag-warn" title="Ohne Anmeldung, nur auf diesem Rechner erreichbar">
              Lokal, ohne Anmeldung
            </span>
          ) : (
            <>
              <span className="hidden text-quiet sm:inline">{user.email}</span>
              <form
                action={async () => {
                  'use server';
                  await signOut({ redirectTo: '/anmelden' });
                }}
              >
                <button type="submit" className="btn btn-small">
                  Abmelden
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
