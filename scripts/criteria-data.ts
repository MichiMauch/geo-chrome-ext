// The criteria as data for the public criteria pages on geo.mauch.rocks
// (website repo, src/criteria/criteria.generated.json). Built from the same
// texts the HTML report uses: name, why it matters and how to fix it per
// criterion, the weights from GEO_CONFIG and the copy-paste templates.
//
// Run: npm run criteria:export -- <output.json>
import { GEO_CONFIG } from '../src/config/geo-config';
import { hasTranslation, setLang, t, type Lang } from '../src/utils/i18n';
import { getFixSnippet } from '../src/utils/fix-snippets';

type CategoryId = 'contentClarity' | 'answerability' | 'trustSources' | 'machineReadability' | 'aiCitation' | 'onPageSeo';

interface Def {
  id: string; // criterion key without the criterion_ prefix
  category: CategoryId;
  weightKey: string; // key in GEO_CONFIG.<category>.weights
  snippet?: string; // recommendation key of the copy-paste template
  // When the criterion counts at all (absent: on every page)
  when?: string;
}

// Category → config section that holds its weights
const CONFIG_SECTION: Record<CategoryId, string> = {
  contentClarity: 'contentClarity',
  answerability: 'answerability',
  trustSources: 'trustSources',
  machineReadability: 'machineReadability',
  aiCitation: 'aiCitation',
  onPageSeo: 'onPageSeo',
};

export const CRITERIA: Def[] = [
  { id: 'h1', category: 'contentClarity', weightKey: 'h1', snippet: 'no_h1' },
  { id: 'hierarchy', category: 'contentClarity', weightKey: 'hierarchy', snippet: 'bad_hierarchy' },
  { id: 'scannable', category: 'contentClarity', weightKey: 'scanability', snippet: 'low_scanability' },
  { id: 'readability', category: 'contentClarity', weightKey: 'readability' },

  { id: 'definitions', category: 'answerability', weightKey: 'definitions', snippet: 'no_definitions' },
  { id: 'lists', category: 'answerability', weightKey: 'lists', snippet: 'no_lists' },
  { id: 'sections', category: 'answerability', weightKey: 'sections', snippet: 'few_sections' },

  { id: 'author', category: 'trustSources', weightKey: 'authorOrg', snippet: 'no_author', when: 'Articles and content pages' },
  { id: 'date', category: 'trustSources', weightKey: 'date', snippet: 'no_date', when: 'Articles and content pages' },
  { id: 'sources', category: 'trustSources', weightKey: 'externalSources', snippet: 'few_sources', when: 'Articles and content pages' },
  { id: 'publisher', category: 'trustSources', weightKey: 'publisher', when: 'Start pages and product pages, instead of author, date and sources' },

  { id: 'schema', category: 'machineReadability', weightKey: 'schemaOrg', snippet: 'no_schema' },
  { id: 'schema_completeness', category: 'machineReadability', weightKey: 'schemaCompleteness', when: 'Pages with structured data' },
  { id: 'entities', category: 'machineReadability', weightKey: 'entities', snippet: 'few_entities' },
  { id: 'semanticHtml', category: 'machineReadability', weightKey: 'semanticHtml', snippet: 'weak_semantic_html' },
  { id: 'internalLinks', category: 'machineReadability', weightKey: 'internalLinks', snippet: 'weak_internal_links' },
  { id: 'llmsTxt', category: 'machineReadability', weightKey: 'llmsTxt', snippet: 'no_llms_txt' },
  { id: 'robotsTxt', category: 'machineReadability', weightKey: 'robotsTxt', snippet: 'ai_bots_blocked' },
  { id: 'crawlerView', category: 'machineReadability', weightKey: 'crawlerView', snippet: 'js_only_content', when: 'Live analysis in the extension, which compares the rendered page with the HTML a crawler gets' },
  { id: 'sitemap', category: 'machineReadability', weightKey: 'sitemap', when: 'Live analysis of a page on the web' },
  { id: 'productData', category: 'machineReadability', weightKey: 'productData', when: 'Product pages' },
  { id: 'localBusiness', category: 'machineReadability', weightKey: 'localBusiness', when: 'Local businesses' },

  { id: 'facts', category: 'aiCitation', weightKey: 'factStatements', snippet: 'no_facts' },
  { id: 'faq', category: 'aiCitation', weightKey: 'faqQa', snippet: 'no_faq' },
  { id: 'sourcedClaims', category: 'aiCitation', weightKey: 'sourcedClaims', snippet: 'no_sourced_claims' },
  { id: 'keyInfoUpfront', category: 'aiCitation', weightKey: 'keyInfoUpfront', snippet: 'no_key_info_upfront' },

  { id: 'title_quality', category: 'onPageSeo', weightKey: 'titleQuality' },
  { id: 'meta_description', category: 'onPageSeo', weightKey: 'metaDescription' },
  { id: 'image_alts', category: 'onPageSeo', weightKey: 'imageAlts' },
  { id: 'indexability', category: 'onPageSeo', weightKey: 'indexability' },
  { id: 'viewport', category: 'onPageSeo', weightKey: 'viewport' },
  { id: 'social_cards', category: 'onPageSeo', weightKey: 'socialCards' },
  { id: 'canonical', category: 'onPageSeo', weightKey: 'canonical', snippet: 'canonical_missing' },
  { id: 'hreflang', category: 'onPageSeo', weightKey: 'hreflang', when: 'Multilingual pages' },
];

const CATEGORY_NAME_KEY: Record<CategoryId, string> = {
  contentClarity: 'cat_contentClarity',
  answerability: 'cat_answerability',
  trustSources: 'cat_trustSources',
  machineReadability: 'cat_machineReadability',
  aiCitation: 'cat_aiCitation',
  onPageSeo: 'cat_onPageSeo',
};

/** "schema_completeness" → "schema-completeness", "llmsTxt" → "llms-txt" */
export const slugOf = (id: string) =>
  id.replace(/_/g, '-').replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();

export function buildCriteria(langs: Lang[] = ['en', 'de', 'fr', 'es', 'pt', 'it']) {
  const weightOf = (d: Def): number => {
    const section = (GEO_CONFIG as unknown as Record<string, { weights?: Record<string, number> }>)[CONFIG_SECTION[d.category]];
    const w = section?.weights?.[d.weightKey];
    if (typeof w !== 'number') throw new Error(`No weight for ${d.category}.${d.weightKey}`);
    return w;
  };

  const categories = (Object.keys(CATEGORY_NAME_KEY) as CategoryId[]).map((id) => ({
    id,
    slug: slugOf(id),
    name: {} as Record<string, string>,
    criteria: CRITERIA.filter((c) => c.category === id).map((c) => c.id),
  }));

  const criteria = CRITERIA.map((d) => ({
    id: d.id,
    slug: slugOf(d.id),
    category: d.category,
    weight: weightOf(d),
    when: d.when ?? null,
    name: {} as Record<string, string>,
    why: {} as Record<string, string>,
    fix: {} as Record<string, string>,
    fixCases: {} as Record<string, { case: string; text: string }[]>,
    snippet: null as null | { language: string; code: string; note: string },
  }));

  for (const lang of langs) {
    setLang(lang);
    for (const cat of categories) cat.name[lang] = t(CATEGORY_NAME_KEY[cat.id as CategoryId]);
    for (const c of criteria) {
      c.name[lang] = t(`criterion_${c.id}`);
      if (hasTranslation(`why_${c.id}`)) c.why[lang] = t(`why_${c.id}`);
      if (hasTranslation(`fix_${c.id}`)) c.fix[lang] = t(`fix_${c.id}`);
      c.fixCases[lang] = FIX_CASES[c.id]?.filter((k) => hasTranslation(`fix_${c.id}_${k}`)).map((k) => ({ case: k, text: t(`fix_${c.id}_${k}`) })) ?? [];
    }
  }

  setLang('en');
  for (const c of criteria) {
    const key = CRITERIA.find((d) => d.id === c.id)!.snippet;
    const s = key ? getFixSnippet(key) : null;
    if (s && s.type === 'snippet') c.snippet = { language: s.language, code: s.code, note: s.note ?? '' };
  }

  // Totals per category, for "weight x of y" on each page
  const categoryWeights: Record<string, number> = {};
  for (const c of criteria) categoryWeights[c.category] = (categoryWeights[c.category] ?? 0) + c.weight;

  return { generatedFrom: 'geo-analyzer-extension', categories, criteria, categoryWeights };
}

// Case-specific fix texts (fix_<id>_<case>) that exist besides or instead of fix_<id>
const FIX_CASES: Record<string, string[]> = {
  title_quality: ['missing', 'short', 'long'],
  meta_description: ['missing', 'short', 'long'],
  llmsTxt: ['fullOnly'],
};
