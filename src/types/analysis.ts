// Einzelner Analyse-Bereich
export interface AnalysisCategory {
  nameKey: string; // Translation key instead of plain text
  score: number; // 0-5
  maxScore: 5;
  details: CategoryDetail[];
  recommendations: string[]; // These are translation keys
}

export interface EvidenceLine {
  key: string;
  params?: Record<string, string | number>;
}

export interface CategoryDetail {
  criterionKey: string; // Translation key
  // The untranslated criterionKey, kept by mapAnalysisResult so history and
  // comparisons don't depend on the UI language
  id?: string;
  found: boolean;
  value?: string | number;
  // Placeholders for `value` when it is a translation key like
  // "{date} (older than 1 year)". Ignored for values that are already text.
  valueParams?: Record<string, string>;
  weight: number;
  // What the check found on this page, for the report: translation keys with
  // their params, set by the analyzer (e.g. { key: 'ev_schema_missing_type',
  // params: { types: 'NewsArticle', missing: 'FAQPage' } }).
  evidence?: EvidenceLine[];
  // Situation-specific fix text key; defaults to `fix_<criterion>`.
  fixKey?: string;
  // Filled by mapAnalysisResult from evidence / why_ / fix_ keys, in the UI
  // language at analysis time (like criterionKey and value).
  evidenceText?: string[];
  // The one finding that best sums up the criterion, shown as the collapsed
  // line in the report (e.g. what is missing rather than what was found).
  teaserText?: string;
  whyText?: string;
  fixText?: string;
  // Progress info for partial completion (e.g., "2/3" or "67%")
  progress?: {
    current: number;
    target: number;
    unitKey?: string; // Translation key for unit (e.g., "unit_lists")
  };
}

// Detected page type — drives adjusted check expectations (a homepage is not
// scored like an article) and the badge in the panel. 'other' means "not
// confidently detected" and MUST behave exactly like the pre-detection logic.
export type PageType = 'homepage' | 'article' | 'product' | 'other';

// Gesamtergebnis
export interface GEOAnalysisResult {
  url: string;
  timestamp: string;
  totalScore: number; // 0-30 (6 categories × 5)
  maxTotalScore: 30;
  rating: ScoreRating;
  categories: {
    contentClarity: AnalysisCategory;
    answerability: AnalysisCategory;
    trustSources: AnalysisCategory;
    machineReadability: AnalysisCategory;
    aiCitation: AnalysisCategory;
    onPageSeo: AnalysisCategory;
  };
  topRecommendations: string[];
  pageType?: PageType;
  // Comparison with the previous analysis of this URL, set when the result
  // is saved to history (panel and report show it).
  changes?: TrendInfo;
  // Recommendation key → affected page elements, computed in the content
  // script at analysis time. Only keys with visible DOM targets are present;
  // consumed by the "show on page" buttons in the panel. Labels are localized
  // per-element explanations rendered as badges next to the marker.
  highlightTargets?: Record<string, HighlightTarget[]>;
  // Heading outline (H1–H6) of the page, attached to the live analyze response
  // only (not persisted to history). Powers the collapsible outline under the
  // "Content clarity" category that visualizes skipped heading levels.
  headings?: HeadingData[];
  // Comparison of the rendered page with the HTML an AI crawler downloads.
  // Live analyses only — absent for the sitemap batch (which already analyzes
  // raw HTML) and when the comparison fetch failed.
  crawlerView?: CrawlerViewData;
}

export interface HighlightTarget {
  selector: string;
  label: string;
  // Optional per-target marker color (outline + badge). When set, it overrides
  // the call-wide severity color — used by the readability markers to color
  // each passage by its own LIX/Flesch band.
  color?: string;
}

export interface ScoreRating {
  level: 'excellent' | 'good' | 'moderate' | 'poor';
  label: string;
  color: string;
}

// DOM-Daten vom Content Script
export interface LeadSummary {
  // The box heading, e.g. "Auf einen Blick"
  heading: string;
  // Its points, from a list or the paragraphs under the heading
  items: string[];
  // Content paragraphs (as in PageData.paragraphs) that come before the box
  paragraphsBefore: number;
}

export interface PageData {
  url: string;
  headings: HeadingData[];
  paragraphs: string[];
  lists: ListData[];
  links: LinkData[];
  meta: MetaData;
  schema: SchemaData[];
  author: AuthorData | null;
  dates: DateData[];
  semanticElements: SemanticElements;
  llmsTxt: LlmsTxtData;
  robotsTxt: RobotsTxtData;
  faqQuestions?: string[];
  // Accordion/FAQ questions whose answer container is empty or missing in the
  // DOM (e.g. closed Radix accordions that only mount on click) — text a
  // crawler never sees.
  faqAnswersHidden?: number;
  // Question headings and accordion questions in the content area, each with
  // the text that follows it up to the next heading (empty when the answer
  // is not in the DOM). Undefined for analyses stored before 4.5.
  questionAnswers?: QuestionAnswer[];
  // A summary box near the start ("Auf einen Blick", "Key takeaways"):
  // undefined when the page has none, or for analyses stored before 4.15.
  leadSummary?: LeadSummary;
  // Primary language subtag of the page content (from <html lang> or
  // schema inLanguage), lowercased, e.g. 'de'. Undefined when unknown.
  lang?: string;
  images: ImageData[];
  openGraph: OpenGraphData;
  twitterCard: TwitterCardData;
  robotsMeta: RobotsMetaData;
  viewport: ViewportData;
  canonical: CanonicalData;
  // Absent in analyses stored before hreflang was checked
  hreflang?: HreflangData;
  // Live analyses only, and only when the server does it
  languageRedirect?: LanguageRedirectData;
  // Absent in analyses stored before tables were read
  tables?: TableData[];
  // Absent in analyses stored before local business data was checked
  local?: LocalSignals;
  // Only set for a live page analysis. The sitemap batch already works on raw
  // HTML, so there is nothing to compare there, and history/report re-renders
  // don't carry it.
  crawlerView?: CrawlerViewData;
  // Live analyses only, like crawlerView: the page fetched with AI crawler
  // User-Agents, to spot CDN/firewall blocks robots.txt does not show.
  botAccess?: BotAccessData;
  // Live analyses only: sitemap presence, this page's entry and lastmod
  sitemap?: SitemapData;
}

// <link rel="alternate" hreflang> of the page plus signs of a language
// switcher, to tell a multilingual page without hreflang from a one-language
// site.
export interface HreflangData {
  alternates: { hreflang: string; href: string }[];
  // Same-site links that switch language (a[hreflang]/a[lang], or a
  // language label pointing to another /xx/ path prefix)
  languageLinks: string[];
  // Live analyses only: where the alternates come from
  sources?: ('html' | 'header' | 'sitemap')[];
  // Live analyses only (utils/language-versions.ts)
  returnLinks?: ReturnLinkData;
}

// Whether the other language versions name this page in their hreflang
export interface ReturnLinkData {
  ok: { hreflang: string; href: string }[];
  // status: the version does not exist (404, 410)
  missing: { hreflang: string; href: string; status?: number }[];
  // Not reachable from here, so nothing is claimed about them
  unchecked: { hreflang: string; href: string }[];
  // href → language the version declares in <html lang>
  languages: Record<string, string>;
}

// One address that answers differently depending on Accept-Language
export interface LanguageRedirectData {
  url: string;
  // redirect: other address; content: same address in another language
  kind: 'redirect' | 'content';
  // language '*' is a request without a preference, like Googlebot's
  variants: { language: string; url: string; lang?: string }[];
}

// Contact details visible anywhere on the page (footer included), to judge
// whether it is a local business and whether its structured data matches
export interface LocalSignals {
  // "Rämistrasse 4, 8001 Zürich" — street with number followed by postcode
  addresses: string[];
  postalCodes: string[];
  // Digits only, national format (+41 44 … → 044…)
  phones: string[];
  // "Öffnungszeiten", "Mo–Fr 08:00–18:00", "opening hours" …
  hasOpeningHours: boolean;
}

// A data table in the content (layout tables and one-row/one-column grids
// are left out)
export interface TableData {
  rows: number;
  cols: number;
  // <th> cells or a <thead>: the columns/rows have names a machine can read
  hasHeader: boolean;
  caption: string | null;
}

export interface CanonicalData {
  // Absolute resolved href of <link rel="canonical">; null when the tag is
  // missing, empty, or unparseable (a broken canonical counts as none).
  href: string | null;
}

export interface ViewportData {
  hasViewport: boolean;
  hasDeviceWidth: boolean;
  userScalableNo: boolean;
  rawContent: string | null;
}

export interface ImageData {
  src: string;
  alt: string | null; // null = attribute missing, '' = explicitly empty (decorative)
  hasAltAttribute: boolean;
}

export interface OpenGraphData {
  title: string | null;
  description: string | null;
  image: string | null;
  url: string | null;
  type: string | null;
}

export interface TwitterCardData {
  card: string | null; // "summary", "summary_large_image", "app", "player"
  title: string | null;
  description: string | null;
  image: string | null;
}

// Result of fetching the page with AI crawler User-Agents (see
// utils/bot-access.ts). Only bots whose request really carried the header
// are listed in `checked`.
export interface BotAccessData {
  checked: string[];
  blocked: { bot: string; status: number }[];
}

// Sitemap check of the live analysis (utils/sitemap-check.ts)
export interface SitemapData {
  exists: boolean;
  declaredInRobots: boolean;
  // null: the walk hit its cap before finding the page
  listed: boolean | null;
  pageLastmod: string | null;
  entries: number;
  lastmodShare: number;
  // Nearly every entry carries the same lastmod day (build time, not edits)
  lastmodUniform: boolean;
  // Bing Webmaster Tools verification visible from outside (DNS is not);
  // the usual way to switch on IndexNow. Information only, not scored.
  bingVerification?: 'meta' | 'file' | null;
  // hreflang in the sitemap; absent when no file that was read has any
  hreflang?: {
    // Of this page's entry
    alternates: { hreflang: string; href: string }[];
    // Addresses of the entries that name this page
    linkedFrom: string[];
  };
}

export interface RobotsMetaData {
  hasNoIndex: boolean;
  hasNoFollow: boolean;
  hasNoArchive: boolean;
  hasNoSnippet: boolean;
  rawContent: string | null; // The original content of <meta name="robots">
  // X-Robots-Tag HTTP header of the page, when it was read (live crawler
  // fetch, sitemap batch). Its noindex/nosnippet count like the meta tag's.
  headerContent?: string | null;
  // Smallest max-snippet:N from meta tag and header (-1 = no limit), when set
  maxSnippet?: number;
  // Share (0–1) of the content text inside data-nosnippet elements
  noSnippetShare?: number;
}

export interface HeadingData {
  level: number;
  text: string;
}

export interface ListData {
  type: 'ul' | 'ol';
  itemCount: number;
  items: string[];
}

export interface QuestionAnswer {
  question: string;
  answer: string;
}

// Only http(s) links; tel:/mailto:/javascript: never make it into the list.
export interface LinkData {
  href: string;
  text: string;
  // Different registrable domain (subdomains of the page's own site count as
  // internal).
  isExternal: boolean;
  // Sits in site chrome (header, nav, footer, aside, share widgets) rather
  // than in the content area.
  isNavigational?: boolean;
  // Text of the paragraph or list item around an external content link, so
  // a link next to a figure or an attribution ("laut Eawag") can count as a
  // source reference. Missing in analyses stored before 4.15.
  context?: string;
}

export interface MetaData {
  title: string;
  description: string;
  author: string;
  publishDate: string | null;
  modifiedDate: string | null;
  ogType: string | null;
}

export interface SchemaData {
  // Primary type, always a plain string ('' when the node has none).
  '@type': string;
  // Every type of the node with the schema.org prefix stripped — use
  // schemaTypesOf() rather than reading '@type' when matching.
  '@types'?: string[];
  name?: string;
  // Author shapes in the wild: a plain name, a node, an array of either, or an
  // @id reference into @graph — resolveSchemaName() handles all of them.
  author?: unknown;
  datePublished?: string;
  dateModified?: string;
  [key: string]: unknown;
}

export interface AuthorData {
  name: string;
  // 'publisher' means the name comes from a schema.org publisher/Organization
  // rather than a person credited as the author.
  source: 'schema' | 'meta' | 'publisher' | 'dom';
}

export interface DateData {
  date: Date;
  formatted: string;
  source: 'time-element' | 'meta' | 'schema' | 'text';
}

export interface SemanticElements {
  hasArticle: boolean;
  hasMain: boolean;
  hasNav: boolean;
  hasAside: boolean;
  hasHeader: boolean;
  hasFooter: boolean;
  hasSection: boolean;
}

export interface LlmsTxtData {
  exists: boolean;
  url?: string;
  hasContent?: boolean;
  contentLength?: number;
  // llms-full.txt — the optional long-form companion carrying the full text
  // instead of just the link index. Checked separately from llms.txt.
  fullExists?: boolean;
  fullUrl?: string;
  fullContentLength?: number;
}

// What an AI crawler without JavaScript receives, compared with the rendered
// page. 'auth-wall' means the cookie-less fetch hit a login screen, so nothing
// can be said about JS rendering — it must not be scored as missing content.
export type CrawlerViewStatus = 'ok' | 'partial' | 'js-only' | 'auth-wall';

export interface CrawlerViewData {
  status: CrawlerViewStatus;
  httpStatus: number;
  renderedChars: number;
  rawChars: number;
  coverage: number; // rawChars / renderedChars, 0–1
  renderedHeadings: number;
  rawHeadings: number;
  renderedHasH1: boolean;
  rawHasH1: boolean;
  renderedSchemaBlocks: number;
  rawSchemaBlocks: number;
  rawBytes: number;
  // Headings visible in the browser but absent from the crawler's HTML
  missingHeadings: string[];
  // X-Robots-Tag response header of the crawler fetch, if any
  xRobotsTag?: string | null;
  // Link response header, which may carry hreflang
  linkHeader?: string | null;
}

export interface RobotsTxtData {
  exists: boolean;
  url?: string;
  // The URL path (incl. query) the allow/disallow verdict was evaluated
  // against — a site may allow `/` but disallow `/blog/`.
  path?: string;
  // Raw robots.txt body, kept so the sitemap batch can re-evaluate the same
  // file against every analyzed URL without re-fetching it.
  content?: string;
  allowedBots: Record<string, boolean>;
  blockedBots: string[];
  totalChecked: number;
  // robots.txt answered with a server error (5xx/429): per RFC 9309 every
  // bot must assume a complete disallow, so all checked bots are blocked.
  unreachable?: boolean;
  httpStatus?: number;
  // Content-Signal line (contentsignals.org, written by Cloudflare's managed
  // robots.txt): search / ai-input / ai-train → 'yes' | 'no', lowercased.
  contentSignals?: Record<string, string>;
}

// Domain dashboard: one row per analyzed URL of a domain
export interface DomainPageSummary {
  url: string; // normalized URL
  path: string; // pathname + search for display
  lastScore: number;
  ratingLabel: string;
  ratingColor: string;
  lastTimestamp: string;
  delta: number | null; // score change vs previous analysis, null if only one
  analysisCount: number;
}

// History
export interface HistoryEntry {
  timestamp: string;
  totalScore: number;
  // Criterion key → met, for "fixed / new since last check". Not-applicable
  // criteria are left out. Absent in entries saved before 4.11.
  checks?: Record<string, boolean>;
  ratingLevel: 'excellent' | 'good' | 'moderate' | 'poor';
  ratingLabel: string;
  ratingColor: string;
}

export interface StoredHistory {
  url: string;
  entries: HistoryEntry[]; // newest-first, max 50
}

export interface TrendInfo {
  direction: 'up' | 'down' | 'flat';
  delta: number; // absolute value
  previousScore: number;
  previousTimestamp: string;
  // Criteria (untranslated keys) that pass now but failed last time, and the
  // other way round. Only criteria checked both times; absent when the
  // previous entry predates per-criterion history.
  fixed?: string[];
  regressed?: string[];
}

// Message Types
export interface AnalyzeMessage {
  action: 'analyze';
}

export interface AnalyzeResponse {
  success: boolean;
  result?: GEOAnalysisResult;
  error?: string;
}
