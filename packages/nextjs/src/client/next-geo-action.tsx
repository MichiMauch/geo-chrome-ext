'use client';

import { usePathname } from 'next/navigation';

import GeoAction, { type GeoActionProps } from './geo-action';

/** GeoAction for Next.js: the path comes from the App Router. */
export default function NextGeoAction(props: GeoActionProps) {
  const pathname = usePathname();
  return <GeoAction {...props} path={props.path ?? pathname} />;
}
