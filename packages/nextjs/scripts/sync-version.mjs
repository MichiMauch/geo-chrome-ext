// The package carries the analyzer's version: one release of the rules is
// one release of the package. Copies the root version before every build.
import { readFileSync, writeFileSync } from 'node:fs';

const root = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
const file = new URL('../package.json', import.meta.url);
const pkg = JSON.parse(readFileSync(file, 'utf8'));

if (pkg.version !== root.version) {
  pkg.version = root.version;
  writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`paul-geo-analyzer version → ${root.version}`);
}
