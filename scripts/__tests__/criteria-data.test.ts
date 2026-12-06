import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCriteria, CRITERIA, slugOf } from '../criteria-data';

// Every criterion the analysis reports somewhere in the corpus, plus the two
// that only exist in a live analysis (the corpus runs on stored HTML)
function criteriaInCorpus(): Set<string> {
  const dir = join(process.cwd(), 'corpus/expected');
  const ids = new Set<string>(['crawlerView', 'sitemap']);
  for (const file of readdirSync(dir)) {
    const json = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    for (const cat of Object.values(json.categories) as { criteria: Record<string, unknown> }[]) {
      for (const key of Object.keys(cat.criteria)) ids.add(key.replace(/^criterion_/, ''));
    }
  }
  return ids;
}

describe('criteria data for the website', () => {
  it('covers exactly the criteria the analysis reports', () => {
    expect(new Set(CRITERIA.map((c) => c.id))).toEqual(criteriaInCorpus());
  });

  it('has a name, a why text, a fix text and a weight for every criterion', () => {
    const data = buildCriteria(['en']);
    for (const c of data.criteria) {
      expect(c.name.en, c.id).not.toMatch(/^criterion_/);
      expect(c.why.en, c.id).toBeTruthy();
      expect(Boolean(c.fix.en) || c.fixCases.en.length > 0, c.id).toBe(true);
      expect(c.weight, c.id).toBeGreaterThan(0);
    }
  });

  it('builds unique URL slugs', () => {
    expect(slugOf('schema_completeness')).toBe('schema-completeness');
    expect(slugOf('llmsTxt')).toBe('llms-txt');
    const slugs = CRITERIA.map((c) => slugOf(c.id));
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
