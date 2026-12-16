// One check: an address someone typed in → the same analysis the CLI runs on
// the HTML the server sends → a compact result for the website plus the full
// HTML report. Analyses run one after another: the analyzers read DOM and
// fetch globals of the process (cli/dom.ts, cli/analyze.ts).
import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { setLang } from '../src/utils/i18n';
import { generateHtmlReport } from '../src/utils/export-html';
import { recommendationMeta, generateRecommendation } from '../src/utils/recommendations';
import type { GEOAnalysisResult } from '../src/types/analysis';
import { analyzeHtml, fetchPage, installFetch, PageFetchError } from '../cli/analyze';
import { installDomGlobals } from '../cli/dom';
import { checkRobotsTxt, robotsPathFromUrl } from '../src/utils/dom-helpers';
import { assertAllowedUrl, BlockedAddressError, isBlockedIp, safeFetch } from './safe-fetch';

// The token sites can address in robots.txt (`User-agent: PaulGEO`); the URL
// explains what the crawler does and how to keep it out.
export const ROBOTS_TOKEN = 'PaulGEO';
export const USER_AGENT = `Mozilla/5.0 (compatible; ${ROBOTS_TOKEN}/1.0; +https://geo.mauch.rocks/bot)`;
const CHECK_TIMEOUT_MS = 60_000;

export class CheckError extends Error {
  constructor(
    readonly code: 'invalid_url' | 'blocked' | 'robots' | 'domain_limit' | 'unreachable' | 'http_error' | 'not_html' | 'timeout' | 'busy' | 'failed',
    message: string,
    readonly httpStatus?: number
  ) {
    super(message);
  }
}

/** "example.com", "www.example.com/path" or a full URL → https URL without fragment. */
export function normalizeUrl(input: unknown): string {
  if (typeof input !== 'string') throw new CheckError('invalid_url', 'Please enter an address.');
  let raw = input.trim();
  if (!raw) throw new CheckError('invalid_url', 'Please enter an address.');
  if (raw.length > 2000) throw new CheckError('invalid_url', 'This address is too long.');
  if (raw.startsWith('//')) raw = raw.slice(2);
  if (!/^https?:\/\//i.test(raw)) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) throw new CheckError('invalid_url', 'Only web addresses (http or https) can be checked.');
    raw = `https://${raw}`;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CheckError('invalid_url', 'That does not look like a web address.');
  }
  // A host without a dot is a typo or an intranet name, never a public site
  if (!url.hostname.includes('.') && !url.hostname.includes(':')) {
    throw new CheckError('invalid_url', 'That does not look like a web address.');
  }
  url.hash = '';
  return url.href;
}

export interface CheckCriterion {
  // Untranslated id ("llmsTxt"), for the criteria pages on geo.mauch.rocks
  id?: string;
  label: string;
  met: boolean;
  value?: string;
  fix?: string;
}

export interface CheckCategory {
  key: string; // contentClarity, answerability, …
  name: string;
  score: number;
  maxScore: number;
  criteria: CheckCriterion[];
}

export interface CheckFinding {
  key: string;
  text: string;
  owner?: string;
  effort?: string;
}

export interface CheckResult {
  url: string;
  finalUrl: string;
  checkedAt: string;
  totalScore: number;
  maxScore: number;
  rating: { level: string; label: string; color: string };
  pageType?: string;
  categories: CheckCategory[];
  findings: CheckFinding[];
  reportId: string;
}

export function summarize(result: GEOAnalysisResult, requestedUrl: string, reportId: string): CheckResult {
  return {
    url: requestedUrl,
    finalUrl: result.url,
    checkedAt: result.timestamp,
    totalScore: Math.round(result.totalScore * 10) / 10,
    maxScore: result.maxTotalScore,
    rating: { level: result.rating.level, label: result.rating.label, color: result.rating.color },
    pageType: result.pageType,
    categories: Object.entries(result.categories).map(([key, c]) => ({
      key,
      name: c.nameKey,
      score: Math.round(c.score * 10) / 10,
      maxScore: c.maxScore,
      criteria: c.details
        .filter((d) => d.weight !== 0)
        .map((d) => {
          const met = d.found && (!d.progress || d.progress.current >= d.progress.target);
          const value = d.value !== undefined && d.value !== '' ? String(d.value) : undefined;
          const id = d.id?.replace(/^criterion_/, '');
          return { ...(id ? { id } : {}), label: d.criterionKey, met, ...(value ? { value } : {}), ...(!met && d.fixText ? { fix: d.fixText } : {}) };
        }),
    })),
    findings: result.topRecommendations.map((key) => {
      const meta = recommendationMeta(key);
      return { key, text: generateRecommendation(key) ?? key, ...(meta ? { owner: meta.owner, effort: meta.effort } : {}) };
    }),
    reportId,
  };
}

// Serializes analyses; refuses new work when too many are waiting.
const MAX_WAITING = 5;
let chain: Promise<unknown> = Promise.resolve();
let waiting = 0;

function serialized<T>(task: () => Promise<T>): Promise<T> {
  if (waiting >= MAX_WAITING) return Promise.reject(new CheckError('busy', 'Too many checks are running right now. Please try again in a minute.'));
  waiting++;
  const run = chain.then(task, task);
  chain = run.catch(() => {}).finally(() => waiting--);
  return run;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CheckError('timeout', 'The site took too long to answer.')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function toCheckError(err: unknown): CheckError {
  if (err instanceof CheckError) return err;
  const cause = err instanceof Error && 'cause' in err ? (err as { cause?: unknown }).cause : undefined;
  if (err instanceof BlockedAddressError || cause instanceof BlockedAddressError) {
    return new CheckError('blocked', 'This address cannot be checked.');
  }
  if (err instanceof PageFetchError) {
    if (err.status > 0) return new CheckError('http_error', `The site answered with HTTP ${err.status}.`, err.status);
    const text = err.message;
    if (/blocked address|not allowed|scheme|port|credentials|host /i.test(text)) return new CheckError('blocked', 'This address cannot be checked.');
    if (/abort|timeout/i.test(text)) return new CheckError('timeout', 'The site took too long to answer.');
    return new CheckError('unreachable', 'The site could not be reached.');
  }
  return new CheckError('failed', 'The check failed. Please try again.');
}

// The guard in safeFetch is what protects; this only turns the common cases
// into a clear message (fetchPage reports every network error as one string).
async function preflight(url: string): Promise<void> {
  const parsed = new URL(url);
  assertAllowedUrl(parsed);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return;
  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new CheckError('unreachable', `The domain ${host} could not be found.`);
  }
  if (addresses.some((a) => isBlockedIp(a.address))) throw new BlockedAddressError();
}

/**
 * Honors the target's robots.txt for our own token, by the same rules the
 * analysis applies to AI crawlers (a `User-agent: *` group counts too). The
 * fetch goes through the installed cache, so the analysis reuses the file.
 * An unreachable robots.txt does not stop the check: a person asked for this
 * one page, and the check itself reports the server error.
 */
export async function assertRobotsAllow(pageUrl: string): Promise<void> {
  const { origin } = new URL(pageUrl);
  const robots = await checkRobotsTxt([ROBOTS_TOKEN], origin, robotsPathFromUrl(pageUrl));
  if (robots.exists && robots.allowedBots[ROBOTS_TOKEN] === false) {
    throw new CheckError(
      'robots',
      `${new URL(pageUrl).host} asks crawlers like ours not to read this page (robots.txt). Use the Chrome extension to check it in your own browser.`
    );
  }
}

export interface CheckOutput {
  result: CheckResult;
  reportHtml: string;
}

/** Fetches and analyzes one address. Throws CheckError with a message for the visitor. */
export function runCheck(url: string): Promise<CheckOutput> {
  return serialized(() =>
    withTimeout(
      (async () => {
        try {
          setLang('en');
          installDomGlobals();
          // Fresh caches per check: robots.txt and llms.txt may have changed since
          installFetch(USER_AGENT, safeFetch);
          await preflight(url);
          await assertRobotsAllow(url);
          const page = await fetchPage(url);
          // A redirect may land on another site with its own rules; that page
          // was fetched already, but it is not analyzed or shown
          if (new URL(page.finalUrl).origin !== new URL(url).origin) await assertRobotsAllow(page.finalUrl);
          if (!/<html|<head|<body|<!doctype html/i.test(page.html.slice(0, 5000))) {
            throw new CheckError('not_html', 'This address does not return an HTML page.');
          }
          const analysis = await analyzeHtml(page, {
            mayFetch: (target) => assertRobotsAllow(target).then(() => true, () => false),
          });
          const reportId = randomBytes(12).toString('base64url');
          return { result: summarize(analysis, url, reportId), reportHtml: generateHtmlReport(analysis) };
        } catch (err) {
          throw toCheckError(err);
        }
      })(),
      CHECK_TIMEOUT_MS
    )
  );
}
