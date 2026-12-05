// Client entry without Next.js ('use client' is added by the build): the same
// button and panel for any React app (Astro islands, Vite, Remix …). The page
// path comes from window.location and follows client-side navigation.
export { default as GeoAction } from '../client/geo-action';
export type { GeoActionProps } from '../client/geo-action';
export type { GeoAnalysisOptions } from '../client/use-geo-analysis';
