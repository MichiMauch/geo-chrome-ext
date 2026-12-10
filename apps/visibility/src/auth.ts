// Login with the company's Google account. Only addresses of ALLOWED_DOMAIN
// get in: the app starts paid requests and holds customers' results.
import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';

export const ALLOWED_DOMAIN = (process.env.AUTH_ALLOWED_DOMAIN ?? 'netnode.ch').toLowerCase();

/** Without a Google client there is no login; the app then serves this machine only (see lib/session.ts). */
export const loginConfigured = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.AUTH_SECRET);

export const allowedEmail = (email: unknown): email is string => typeof email === 'string' && email.toLowerCase().endsWith(`@${ALLOWED_DOMAIN}`);

export const { handlers, auth, signIn, signOut } = NextAuth({
  // `hd` only preselects the company account on Google's page; the check is in signIn below.
  providers: loginConfigured ? [Google({ authorization: { params: { hd: ALLOWED_DOMAIN, prompt: 'select_account' } } })] : [],
  session: { strategy: 'jwt', maxAge: 60 * 60 * 24 * 14 },
  trustHost: true,
  pages: { signIn: '/anmelden', error: '/anmelden' },
  callbacks: {
    signIn({ account, profile }) {
      return account?.provider === 'google' && profile?.email_verified === true && allowedEmail(profile.email);
    },
    authorized({ auth: session }) {
      return allowedEmail(session?.user?.email);
    },
  },
});
