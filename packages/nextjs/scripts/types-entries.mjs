// Type entries next to the bundles, so `paul-geo-nextjs`, `/client` and
// `/server` resolve their declarations.
import { writeFileSync } from 'node:fs';

for (const [entry, source] of [
  ['index', 'index'],
  ['client', 'client/index'],
  ['server', 'server/index'],
]) {
  writeFileSync(
    new URL(`../dist/${entry}.d.mts`, import.meta.url),
    `export * from './types/packages/nextjs/src/${source}';\n`
  );
}
