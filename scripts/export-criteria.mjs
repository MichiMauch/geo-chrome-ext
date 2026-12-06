// Writes the criteria data (scripts/criteria-data.ts) as JSON, for the
// criteria pages of the website repo:
//   npm run criteria:export -- ../website-paul-geo-chrome-ext/src/criteria/criteria.generated.json
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('Usage: npm run criteria:export -- <output.json>');
  process.exit(1);
}
const vite = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { buildCriteria } = await vite.ssrLoadModule('/scripts/criteria-data.ts');
  const data = buildCriteria();
  writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  console.log(`${data.criteria.length} criteria → ${out}`);
} finally {
  await vite.close();
}
