'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { usePagePath } from './page-path';
import type {
  BotAccessData,
  GEOAnalysisResult,
  Lang,
} from '../core';

export type GeoCore = typeof import('../core');

// Score of the analysis before the last content change
export type GeoPrevious = { totalScore: number; timestamp: string };

export type GeoState =
  | { status: 'idle' }
  | { status: 'running'; core: GeoCore }
  | {
      status: 'done';
      core: GeoCore;
      result: GEOAnalysisResult;
      previous?: GeoPrevious;
    }
  | { status: 'error'; core: GeoCore | null };

// The NodeHive toolbar, its tooltips and our panel are not page content. The
// toolbar renders inside <main>, so without this its list and labels would be scored,
// and opening the panel would count as a content change. Same for the
// "show on page" badges. Only the toolbar root (fixed) and its tooltips:
// other nh: elements, like the visual editor wrapper, hold the page content.
export const GEO_IGNORE_SELECTOR =
  '[data-geo-ignore], [class~="nh:fixed"], [data-slot="tooltip-content"], #geoa-highlight-badges';

// Bump when the analysis changes without a new geo-core version
const STORAGE_PREFIX = 'geo:v6:';
const LANGS: Lang[] = ['de', 'fr', 'it', 'en'];

type CachedAnalysis = {
  hash: string;
  version: string;
  lang: Lang;
  published: boolean;
  result: GEOAnalysisResult;
  previous?: GeoPrevious;
};

function readCache(key: string): CachedAnalysis | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as CachedAnalysis) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, entry: CachedAnalysis) {
  try {
    window.localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Storage full or blocked: the next visit simply analyzes again
  }
}

export const DEFAULT_PROBE_ENDPOINT = '/api/geo/bot-probe';

// `fresh` skips the server's short-lived probe cache (manual re-check)
async function probeBotAccess(endpoint: string, pageUrl: string, fresh: boolean) {
  const { pathname, search } = new URL(pageUrl);
  const query = new URLSearchParams({ path: pathname + search });
  if (fresh) query.set('fresh', '1');
  const response = await fetch(`${endpoint}?${query}`);
  if (!response.ok) return undefined;
  return ((await response.json()) as BotAccessData | null) ?? undefined;
}

function whenIdle(callback: () => void) {
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(callback, { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(callback, 1500);
  return () => clearTimeout(id);
}

/**
 * Analyzes the page once the browser is idle and keeps the result per path
 * until the content changes. `contentVersion` (the node's changed date)
 * triggers a new check after a save and router.refresh(); `published: false`
 * marks a draft, which skips the checks that need the public page.
 */
export type GeoAnalysisOptions = {
  /** Language of the analysis texts: de, fr, it or en (default de) */
  editorLocale: string;
  /** Changes after a save (e.g. the node's changed date): analyze again */
  contentVersion?: string;
  /** false for a draft: checks that need the public page are left out */
  published?: boolean;
  /** Route of createBotProbeHandler; null skips the firewall check */
  probeEndpoint?: string | null;
  /**
   * The editor sees a different (often noindex) view than a crawler, so the
   * robots directives come from an anonymous fetch. Default true.
   */
  signedInView?: boolean;
  /** Further host UI to leave out of the analysis (CSS selector) */
  ignoreSelector?: string;
  /**
   * Path of the current page from the host's router (Next.js passes
   * usePathname()). Without it the path comes from window.location.
   */
  path?: string;
};

export function useGeoAnalysis({
  editorLocale,
  contentVersion,
  published = true,
  probeEndpoint = DEFAULT_PROBE_ENDPOINT,
  signedInView = true,
  ignoreSelector,
  path,
}: GeoAnalysisOptions) {
  const exclude = ignoreSelector
    ? `${GEO_IGNORE_SELECTOR}, ${ignoreSelector}`
    : GEO_IGNORE_SELECTOR;
  const pathname = usePagePath(path);
  const lang: Lang = LANGS.includes(editorLocale as Lang)
    ? (editorLocale as Lang)
    : 'de';
  const [state, setState] = useState<GeoState>({ status: 'idle' });
  const runId = useRef(0);

  const run = async (force: boolean) => {
    const id = ++runId.current;
    let core: GeoCore | null = null;
    try {
      core = await import('../core');
      core.setLang(lang);
      const key = STORAGE_PREFIX + pathname;
      const hash = core.pageContentHash(exclude);
      const cached = readCache(key);
      // Same rules and same publication state: results are comparable
      const comparable =
        cached?.version === core.GEO_CORE_VERSION &&
        cached.published === published;
      if (
        !force &&
        comparable &&
        cached.hash === hash &&
        cached.lang === lang
      ) {
        setState({
          status: 'done',
          core,
          result: cached.result,
          previous: cached.previous,
        });
        return;
      }
      // A new content version moves the last score to "previous"; analyzing
      // the same content again keeps the comparison it had
      const previous = !comparable
        ? undefined
        : cached.hash !== hash
          ? {
              totalScore: cached.result.totalScore,
              timestamp: cached.result.timestamp,
            }
          : cached.previous;

      setState({ status: 'running', core });
      core.clearHighlights();
      const result = await core.analyzePage({
        lang,
        probeBotAccess: probeEndpoint
          ? (pageUrl: string) => probeBotAccess(probeEndpoint, pageUrl, force)
          : undefined,
        bypassCdnCache: true,
        exclude,
        signedInView,
        unpublished: !published,
      });
      if (id !== runId.current) return;
      writeCache(key, {
        hash,
        version: core.GEO_CORE_VERSION,
        lang,
        published,
        result,
        previous,
      });
      setState({ status: 'done', core, result, previous });
    } catch (error) {
      console.error('GEO analysis failed:', error);
      if (id === runId.current) setState({ status: 'error', core });
    }
  };

  const check = useEffectEvent(() => void run(false));
  useEffect(() => whenIdle(check), [lang, pathname, contentVersion, published]);

  return { state, reanalyze: () => void run(true) };
}
