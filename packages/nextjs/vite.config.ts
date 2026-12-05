import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

import { dropLanguages } from '../../scripts/vite-drop-languages';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

// Five entries:
//   index  – smart action factory, usable from a server component
//   client – button and panel for Next.js ('use client', path from the App
//            Router); loads the analyzer lazily, so the 650 kB only reach
//            editors who open a page
//   react  – the same button and panel without Next.js ('use client')
//   mount  – mountGeo()/loadGeoWhen() for any website; tiny until mounted
//   server – route handler for the bot probe
// The analyzer (lib/) is bundled in, so rules and UI ship as one version.
export default defineConfig({
  define: { __GEO_VERSION__: JSON.stringify(version) },
  plugins: [dropLanguages()],
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    minify: false,
    lib: {
      entry: {
        index: 'src/index.ts',
        client: 'src/client/index.ts',
        react: 'src/react/index.ts',
        mount: 'src/mount/index.ts',
        server: 'src/server/index.ts',
      },
      formats: ['es'],
    },
    rollupOptions: {
      // paul-geo-analyzer/client: the index entry reaches the component through
      // the package's own client entry, so Next keeps the 'use client' boundary
      external: [/^react($|\/)/, /^react-dom($|\/)/, /^next($|\/)/, /^paul-geo-analyzer\//],
      output: {
        entryFileNames: '[name].mjs',
        chunkFileNames: 'chunks/[name]-[hash].mjs',
        // The labels are used on both sides: geoSmartAction() reads the title
        // on the server. Inside the 'use client' module they would become a
        // client reference there, so they get a plain chunk of their own.
        manualChunks: (id) => {
          if (id.includes('/src/client/geo-labels')) return 'labels';
          // The analyzer from the repository root (lib/, src/)
          if (!id.includes('/packages/nextjs/') && !id.includes('/node_modules/')) return 'analyzer';
          return undefined;
        },
        // Next needs the directive at the top of the client module; Rollup
        // drops module-level directives, so it is added back here.
        banner: (chunk) =>
          chunk.isEntry && (chunk.name === 'client' || chunk.name === 'react') ? "'use client';" : '',
      },
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return;
        warn(warning);
      },
    },
  },
  test: {
    environment: 'node',
    alias: { 'paul-geo-analyzer/client': new URL('./src/client/index.ts', import.meta.url).pathname },
  },
});
