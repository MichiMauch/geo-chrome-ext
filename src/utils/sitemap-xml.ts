// Reads sitemap files as text. A sitemap may have 50 MB and 50,000 entries;
// as a DOM tree that takes one to two gigabytes of memory, for a handful of
// values per entry.

export interface SitemapEntry {
  kind: 'url' | 'sitemap';
  loc: string;
  // Content of the element, for the values few entries are asked for
  block: string;
}

const ROOT = /<([\w-]+:)?(urlset|sitemapindex)(?=[\s>])/;

function decode(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (all, dec, hex, name) => {
      if (name) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[String(name).toLowerCase()] ?? all;
      const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .trim();
}

/** Text of the first element with this (prefixed) name in a piece of XML, or ''. */
export function elementText(xml: string, name: string): string {
  const start = xml.search(new RegExp(`<${name}(?=[\\s>])`));
  if (start < 0) return '';
  const open = xml.indexOf('>', start);
  const end = xml.indexOf(`</${name}`, open);
  return open < 0 || end < 0 ? '' : decode(xml.slice(open + 1, end));
}

/** The entries of a sitemap or sitemap index; null when the text is neither. */
export function readSitemap(text: string): { prefix: string; entries: Iterable<SitemapEntry> } | null {
  const xml = text.includes('<!--') ? text.replace(/<!--[\s\S]*?-->/g, '') : text;
  const root = xml.slice(0, 20_000).match(ROOT);
  if (!root) return null;
  // <loc> has the prefix of the root; <image:loc> belongs to another namespace
  const prefix = root[1] ?? '';
  return {
    prefix,
    entries: {
      *[Symbol.iterator]() {
        const open = new RegExp(`<${prefix}(url|sitemap)(?=[\\s>])[^>]*>`, 'g');
        open.lastIndex = root.index ?? 0;
        for (let m = open.exec(xml); m; m = open.exec(xml)) {
          const end = xml.indexOf(`</${prefix}${m[1]}>`, open.lastIndex);
          if (end < 0) return;
          const block = xml.slice(open.lastIndex, end);
          open.lastIndex = end;
          const loc = elementText(block, `${prefix}loc`);
          if (loc) yield { kind: m[1] as SitemapEntry['kind'], loc, block };
        }
      },
    },
  };
}

/** <xhtml:link rel="alternate" hreflang="…" href="…"> of an entry. */
export function entryAlternates(block: string): { hreflang: string; href: string }[] {
  const out: { hreflang: string; href: string }[] = [];
  for (const [, attributes] of block.matchAll(/<(?:[\w-]+:)?link\s([^>]*)>/g)) {
    const attribute = (name: string) => {
      const m = attributes.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
      return m ? decode(m[1] ?? m[2]) : '';
    };
    const hreflang = attribute('hreflang');
    const href = attribute('href');
    if (hreflang && /^https?:\/\//i.test(href) && /\balternate\b/i.test(attribute('rel'))) out.push({ hreflang, href });
  }
  return out;
}
