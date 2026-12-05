import { afterEach, expect, it, vi } from 'vitest';

import { currentPath, subscribeToPath } from './page-path';

afterEach(() => vi.unstubAllGlobals());

function fakeWindow(pathname: string) {
  const target = new EventTarget();
  const navigation = new EventTarget();
  const win = Object.assign(target, { location: { pathname }, navigation });
  vi.stubGlobal('window', win);
  return win;
}

it('reads the path from window.location', () => {
  fakeWindow('/tiny-house/wc-ohne-wasser');
  expect(currentPath()).toBe('/tiny-house/wc-ohne-wasser');
});

it('is empty without a window (server rendering)', () => {
  vi.stubGlobal('window', undefined);
  expect(currentPath()).toBe('');
});

it('reports back/forward, Astro view transitions and navigations until unsubscribed', () => {
  const win = fakeWindow('/a');
  const onChange = vi.fn();
  const unsubscribe = subscribeToPath(onChange);

  win.dispatchEvent(new Event('popstate'));
  win.dispatchEvent(new Event('astro:page-load'));
  win.navigation.dispatchEvent(new Event('navigatesuccess'));
  expect(onChange).toHaveBeenCalledTimes(3);

  unsubscribe();
  win.dispatchEvent(new Event('popstate'));
  win.navigation.dispatchEvent(new Event('navigatesuccess'));
  expect(onChange).toHaveBeenCalledTimes(3);
});
