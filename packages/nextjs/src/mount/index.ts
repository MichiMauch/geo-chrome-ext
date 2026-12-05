// Entry for any website, with or without a framework. Tiny on its own: the
// button, React rendering and the analyzer load only when mountGeo() runs,
// so visitors who never pass the check download none of it.
// The host still needs react and react-dom installed.
import type { GeoActionProps } from '../client/geo-action';

export type MountGeoOptions = GeoActionProps & {
  /** Element to render into; default: a new element at the end of <body> */
  target?: HTMLElement;
};

/** Removes the button and the panel again. */
export type UnmountGeo = () => void;

/**
 * Adds the GEO button (default: floating at the bottom right) and its panel
 * to the page. The host decides who gets it: call this only for owners or
 * editors, or use loadGeoWhen().
 */
export async function mountGeo(options: MountGeoOptions): Promise<UnmountGeo> {
  const { render } = await import('./render');
  return render(options);
}

/**
 * Mounts the GEO button only when `check` resolves to true, e.g. a request to
 * the site's own "am I signed in?" endpoint. A failing check counts as false.
 * Resolves to the unmount function, or null when the check did not pass.
 *
 *   loadGeoWhen(() => fetch('/api/admin/me').then((r) => r.ok), { editorLocale: 'de' })
 */
export async function loadGeoWhen(
  check: () => boolean | Promise<boolean>,
  options: MountGeoOptions
): Promise<UnmountGeo | null> {
  let allowed = false;
  try {
    allowed = (await check()) === true;
  } catch {
    allowed = false;
  }
  return allowed ? mountGeo(options) : null;
}
