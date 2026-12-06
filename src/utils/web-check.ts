// The way from the extension to the online check on geo.mauch.rocks/check.
// The check runs on our server and can only reach public pages, so the button
// is offered only for those. Query and fragment are dropped: they may carry
// session ids or tokens, and the check does not need them to read the page.
const CHECK_PAGE = 'https://geo.mauch.rocks/check';

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.test|.*\.internal|.*\.lan|.*\.home\.arpa)$/i;
const PRIVATE_IPV4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/** The /check address for a page, or null when the online check cannot reach it. */
export function webCheckUrl(pageUrl: string | null | undefined): string | null {
  if (!pageUrl) return null;
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== '80' && url.port !== '443') return null;
  const host = url.hostname;
  if (host.startsWith('[')) return null; // IPv6 literal: almost always local
  if (!host.includes('.') || PRIVATE_HOST.test(host) || PRIVATE_IPV4.test(host)) return null;

  const target = `${url.protocol}//${url.host}${url.pathname}`;
  const params = new URLSearchParams({
    url: target,
    utm_source: 'extension',
    utm_medium: 'panel',
    utm_campaign: 'web-check',
  });
  return `${CHECK_PAGE}?${params}`;
}
