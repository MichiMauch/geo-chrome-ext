// Without a login the app serves this machine only. Two conditions: the
// process is a development server or was started with VISIBILITY_LOCAL=1
// (never set in the container), and the request names this machine as host.

/** True for the host names of this machine. */
export const isLocalHost = (host: string | null): boolean => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host ?? '');

export function isLocalRequest(headers: { get(name: string): string | null }): boolean {
  if (process.env.NODE_ENV === 'production' && process.env.VISIBILITY_LOCAL !== '1') return false;
  const forwarded = headers.get('x-forwarded-host');
  return isLocalHost(headers.get('host')) && (forwarded === null || isLocalHost(forwarded));
}
