// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { recordCheck, toRow } from '../db';
import type { CheckResult } from '../check';

const result = {
  url: 'https://example.com/',
  finalUrl: 'https://www.example.com/de',
  checkedAt: '2026-12-06T08:00:00.000Z',
  totalScore: 17.2,
  maxScore: 30,
  rating: { level: 'moderate', label: 'Needs Improvement', color: '#eab308' },
  pageType: 'homepage',
  categories: [
    { key: 'contentClarity', name: 'Content Clarity & Structure', score: 3, maxScore: 5, criteria: [] },
    { key: 'onPageSeo', name: 'On-Page SEO', score: 4.5, maxScore: 5, criteria: [] },
  ],
  findings: [{ key: 'no_lists', text: 'Structure information with lists.' }, { key: 'canonical_missing', text: '…' }],
  reportId: 'abcdefghijklmnop',
} satisfies CheckResult;

describe('toRow', () => {
  it('stores the result without texts, report or visitor data', () => {
    const row = toRow({ url: 'https://example.com/', status: 'ok', cached: false, durationMs: 1234, result });
    expect(row).toEqual({
      url: 'https://example.com/',
      final_url: 'https://www.example.com/de',
      host: 'example.com',
      status: 'ok',
      error_code: null,
      cached: false,
      duration_ms: 1234,
      score: 17.2,
      rating_level: 'moderate',
      page_type: 'homepage',
      categories: { contentClarity: 3, onPageSeo: 4.5 },
      findings: ['no_lists', 'canonical_missing'],
    });
    expect(JSON.stringify(row)).not.toContain('reportId');
    expect(JSON.stringify(row)).not.toContain('Structure information');
  });

  it('stores a failed check with its error code', () => {
    expect(toRow({ url: 'https://www.facebook.com/x', status: 'error', cached: false, durationMs: 80, errorCode: 'robots' })).toMatchObject({
      host: 'facebook.com',
      status: 'error',
      error_code: 'robots',
      score: null,
      findings: null,
    });
  });

  it('does nothing without a database', () => {
    expect(() => recordCheck({ url: 'https://example.com/', status: 'ok', cached: true, result })).not.toThrow();
  });
});
