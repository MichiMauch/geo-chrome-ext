// Is a hreflang value a language code, and if not, what was probably meant?
//
// hreflang takes a language (ISO 639-1), optionally followed by a region
// (ISO 3166-1): "de", "de-CH". A frequent mistake is the country alone. Some
// of those are no language at all ("at", "us"), others silently mean another
// language: "ch" is Chamorro, "be" Belarusian, "ca" Catalan.

const ISO_639_1 = new Set(
  ('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu ' +
    'fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu iw ja jv ka kg ki kj kk kl km kn ' +
    'ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os ' +
    'pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ' +
    'ug uk ur uz ve vi vo wa wo xh yi yo za zh zu').split(' ')
);

// ISO 3166-1 alpha-2, plus XK (Kosovo, user-assigned but in general use)
const ISO_3166_1 = new Set(
  ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH ' +
    'CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN ' +
    'GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI ' +
    'LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM ' +
    'PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD ' +
    'TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW').split(' ')
);

// Not ISO, but what people write for the United Kingdom
const REGION_ALIAS: Record<string, string> = { UK: 'GB' };

// Languages besides the most common one that a site for this country is
// likely to be in. The most common one comes from Intl.Locale.
const MORE_LANGUAGES: Record<string, string[]> = {
  BE: ['fr', 'de'],
  CA: ['fr'],
  CH: ['fr', 'it', 'rm', 'en'],
  FI: ['sv'],
  IN: ['en'],
  LU: ['fr', 'de', 'en'],
  US: ['es'],
  ZA: ['en', 'af'],
};

// Codes that are a language on paper, but on a website practically always the
// country (Chamorro, Ewe, Kanuri, Church Slavonic, Twi)
const RARE_LANGUAGES = new Set(['ch', 'cu', 'ee', 'kr', 'tw']);

const SHAPE = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/i;

export interface HreflangCodeIssue {
  code: string;
  // country: a country where the language belongs; invalid: anything else
  kind: 'country' | 'invalid';
  // The value that was probably meant, when it can be told
  suggestion?: string;
}

function countryOf(code: string): string | null {
  const upper = code.toUpperCase();
  const region = REGION_ALIAS[upper] ?? upper;
  return ISO_3166_1.has(region) ? region : null;
}

function mainLanguage(region: string): string | undefined {
  try {
    const { language } = new Intl.Locale(`und-${region}`).maximize();
    return language && language !== 'und' ? language : undefined;
  } catch {
    return undefined;
  }
}

function languagesOf(region: string): string[] {
  const main = mainLanguage(region);
  return [...(main ? [main] : []), ...(MORE_LANGUAGES[region] ?? [])];
}

// "/fr/produits" → fr
function pathLanguage(href: string | undefined): string | undefined {
  try {
    return href ? new URL(href).pathname.match(/^\/([a-z]{2})(?:[-_][a-z]{2})?(?:\/|$)/i)?.[1].toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Checks one hreflang value; null when it is fine. `pageLang` is the language
 * the target page declares itself, where known. It decides the codes that are
 * both a language and a country: "ca" on a French page is Canada, on any
 * other page it stays Catalan.
 */
export function checkHreflangCode(code: string, pageLang?: string, href?: string): HreflangCodeIssue | null {
  if (code.toLowerCase() === 'x-default') return null;
  const lang = pageLang?.toLowerCase().split(/[-_]/)[0];

  if (!SHAPE.test(code)) {
    // "de_CH" is the notation of PHP and Java locales
    const dashed = code.replace(/_/g, '-');
    if (dashed === code || !SHAPE.test(dashed)) return { code, kind: 'invalid' };
    const inner = checkHreflangCode(dashed, pageLang, href);
    const suggestion = inner ? inner.suggestion : dashed;
    return { code, kind: inner?.kind ?? 'invalid', ...(suggestion ? { suggestion } : {}) };
  }

  const parts = code.split('-');
  const first = parts[0].toLowerCase();
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  const region = last && /^[a-z]{2}$/i.test(last) ? last : undefined;

  const country = first.length === 2 ? countryOf(first) : null;
  if (country) {
    const local = languagesOf(country);
    // "CH-de": country and language swapped
    const swapped = region && ISO_639_1.has(region.toLowerCase()) ? region.toLowerCase() : undefined;
    const isCountry =
      !ISO_639_1.has(first) ||
      first === 'ch' ||
      (RARE_LANGUAGES.has(first) && lang !== first) ||
      (lang !== undefined && lang !== first && !local.includes(first) && local.includes(lang) && (!swapped || swapped === lang || countryOf(region!) === country));
    if (isCountry) {
      const fromPath = pathLanguage(href);
      const meant =
        (swapped && local.includes(swapped) ? swapped : undefined) ??
        (lang && local.includes(lang) ? lang : undefined) ??
        (fromPath && local.includes(fromPath) ? fromPath : undefined) ??
        local[0];
      return { code, kind: 'country', ...(meant ? { suggestion: `${meant}-${country}` } : {}) };
    }
  } else if (first.length === 2 && !ISO_639_1.has(first)) {
    return { code, kind: 'invalid' };
  }

  if (region && !ISO_3166_1.has(region.toUpperCase())) {
    const alias = REGION_ALIAS[region.toUpperCase()];
    return { code, kind: 'invalid', ...(alias ? { suggestion: [...parts.slice(0, -1), alias].join('-') } : {}) };
  }
  return null;
}
