// Optional host permission per website (manifest: optional_host_permissions).
// activeTab only covers the tab the toolbar icon was clicked on and is lost on
// a page switch; a click inside the side panel does not grant it. A site the
// user allows once can be analyzed from the panel's refresh button.

/** Match pattern for one host (http and https), or null for other schemes. */
export function sitePattern(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return `*://${parsed.hostname}/*`;
  } catch {
    return null;
  }
}

/** Host name to show in the "allow access" button. */
export function siteHost(url: string | undefined | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export async function hasSiteAccess(url: string | undefined | null): Promise<boolean> {
  const pattern = sitePattern(url);
  if (!pattern) return false;
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

/**
 * Shows Chrome's permission dialog for this site. Must be called
 * synchronously from a click handler (no await before it), otherwise Chrome
 * rejects the request for lack of a user gesture.
 */
export function requestSiteAccess(url: string | undefined | null): Promise<boolean> {
  const pattern = sitePattern(url);
  if (!pattern) return Promise.resolve(false);
  return chrome.permissions.request({ origins: [pattern] }).catch(() => false);
}
