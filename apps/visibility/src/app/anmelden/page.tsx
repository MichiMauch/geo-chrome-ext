import Image from 'next/image';
import { redirect } from 'next/navigation';
import { ALLOWED_DOMAIN, loginConfigured, signIn } from '@/auth';
import { currentUser } from '@/lib/session';

export const metadata = { title: 'Anmelden' };

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect('/');
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Image src="/mark.png" alt="" width={40} height={40} unoptimized />
      <h1 className="mt-5 text-2xl font-bold">KI-Sichtbarkeit</h1>
      <p className="mt-2 text-ink-2">Misst, ob KI-Assistenten eine Marke nennen und zitieren, und macht daraus den Bericht für den Kunden. Ein Werkzeug von Paul AI GEO Analyzer für das Team von NETNODE.</p>
      {loginConfigured ? (
        <>
          {error && (
            <p className="mt-6 rounded-(--radius-control) bg-bad-wash px-3.5 py-3 text-sm" role="alert">
              {error === 'AccessDenied' ? `Dieses Konto hat keinen Zugang. Bitte mit einer Adresse @${ALLOWED_DOMAIN} anmelden.` : 'Die Anmeldung hat nicht geklappt. Bitte noch einmal versuchen.'}
            </p>
          )}
          <form
            className="mt-7"
            action={async () => {
              'use server';
              await signIn('google', { redirectTo: '/' });
            }}
          >
            <button type="submit" className="btn btn-primary w-full">
              Mit Google anmelden
            </button>
          </form>
          <p className="help mt-3">Zugang haben Konten @{ALLOWED_DOMAIN}.</p>
        </>
      ) : (
        <p className="mt-6 rounded-(--radius-control) bg-warn-wash px-3.5 py-3 text-sm" role="alert">
          Die Anmeldung ist auf diesem Server nicht eingerichtet. Ohne sie ist die App nur auf dem eigenen Rechner erreichbar.
        </p>
      )}
    </main>
  );
}
