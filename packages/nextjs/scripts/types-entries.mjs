// Type entries next to the bundles, so `paul-geo-analyzer` and its subpaths
// (`/client`, `/react`, `/mount`, `/server`) resolve their declarations.
import { writeFileSync } from 'node:fs';

for (const [entry, source] of [
  ['index', 'index'],
  ['client', 'client/index'],
  ['react', 'react/index'],
  ['mount', 'mount/index'],
  ['server', 'server/index'],
]) {
  writeFileSync(
    new URL(`../dist/${entry}.d.mts`, import.meta.url),
    `export * from './types/packages/nextjs/src/${source}';\n`
  );
}
