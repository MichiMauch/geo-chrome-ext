import { useSyncExternalStore } from 'react';

// Path of the current page without a framework router. Client-side
// navigations announce themselves differently: history.back/forward fires
// popstate, Astro's view transitions fire astro:page-load, and the Navigation
// API (where available) reports every navigation.
const NAVIGATION_EVENTS = ['popstate', 'astro:page-load'] as const;

export function currentPath(): string {
  return typeof window === 'undefined' ? '' : window.location.pathname;
}

export function subscribeToPath(onChange: () => void): () => void {
  for (const name of NAVIGATION_EVENTS) window.addEventListener(name, onChange);
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('navigatesuccess', onChange);
  return () => {
    for (const name of NAVIGATION_EVENTS) window.removeEventListener(name, onChange);
    navigation?.removeEventListener('navigatesuccess', onChange);
  };
}

/** The page path, or `path` when the host's router already knows it. */
export function usePagePath(path?: string): string {
  const fromLocation = useSyncExternalStore(subscribeToPath, currentPath, () => '');
  return path ?? fromLocation;
}
