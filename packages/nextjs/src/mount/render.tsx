import { createRoot } from 'react-dom/client';

import GeoAction from '../client/geo-action';
import type { MountGeoOptions, UnmountGeo } from './index';

export function render({ target, ...props }: MountGeoOptions): UnmountGeo {
  const container = target ?? document.createElement('div');
  // Our own UI is never page content
  container.setAttribute('data-geo-ignore', '');
  if (!target) document.body.append(container);

  const root = createRoot(container);
  root.render(<GeoAction variant="floating" {...props} />);

  return () => {
    root.unmount();
    if (!target) container.remove();
  };
}
