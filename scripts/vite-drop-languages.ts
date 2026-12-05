import type { Plugin } from 'vite';

// Languages the embedding sites need. The extension keeps all six; the
// library drops the others, which are a good part of its size.
const LIB_LANGS = ['de', 'fr', 'it', 'en'];
const ALL_LANGS = ['en', 'de', 'fr', 'es', 'pt', 'it'];
const TRANSLATION_FILES = /src\/(utils\/i18n|i18n\/report\/[^/]+)\.ts$/;

// Removes the top-level `  xx: {` … `  },` blocks of unused languages from the
// translation files. A block that does not close as expected fails the build.
export function dropLanguages(): Plugin {
  const dropped = ALL_LANGS.filter((lang) => !LIB_LANGS.includes(lang));
  return {
    name: 'geo-drop-languages',
    enforce: 'pre',
    transform(code, id) {
      if (!TRANSLATION_FILES.test(id)) return null;
      const lines = code.split('\n');
      const out: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const start = lines[i].match(/^ {2}([a-z]{2}): \{$/);
        if (start && dropped.includes(start[1])) {
          const end = lines.findIndex((line, j) => j > i && /^ {2}\},?$/.test(line));
          if (end === -1) this.error(`Unclosed "${start[1]}" block in ${id}`);
          i = end;
          continue;
        }
        out.push(lines[i]);
      }
      return { code: out.join('\n'), map: null };
    },
  };
}
