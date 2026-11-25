import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { dropLanguages } from './scripts/vite-drop-languages';

// The analyzer as one browser ES module (dist-lib/geo-core.mjs) for websites
// that embed it; types come from tsconfig.lib.json.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: { __GEO_VERSION__: JSON.stringify(version) },
  plugins: [dropLanguages()],
  build: {
    outDir: 'dist-lib',
    emptyOutDir: true,
    target: 'es2020',
    minify: false,
    lib: {
      entry: 'lib/index.ts',
      formats: ['es'],
      fileName: () => 'geo-core.mjs',
    },
  },
});
