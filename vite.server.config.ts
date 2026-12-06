import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// The check service as one ESM file for Node (dist-server/server.mjs).
// jsdom and undici stay external (server/package.json), src/ and cli/ are bundled.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: { __GEO_VERSION__: JSON.stringify(version) },
  build: {
    ssr: 'server/index.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'server.mjs' } },
  },
});
