// Who is asking. With a Google client configured, a signed-in address of the
// company. Without one (local development) the app serves this machine only:
// a request under any other host name is refused, so an instance deployed
// without its login never answers.
import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { allowedEmail, auth, loginConfigured } from '@/auth';
import { isLocalRequest } from './session-host';

export interface User {
  name: string;
  email: string;
  local: boolean;
}

export async function currentUser(): Promise<User | null> {
  if (!loginConfigured) {
    return isLocalRequest(await headers()) ? { name: 'Lokal', email: '', local: true } : null;
  }
  const session = await auth();
  const email = session?.user?.email;
  return allowedEmail(email) ? { name: session?.user?.name ?? email, email, local: false } : null;
}

/** For pages: sends an unknown visitor to the login. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/anmelden');
  return user;
}
