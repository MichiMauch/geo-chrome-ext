// Every online check, stored for the internal dashboard (api.geo.mauch.rocks/
// dashboard, behind basic auth). Shares the Postgres database of the
// analytics API (geo-analytics-api), which reads this table.
//
// Stored: the address, the result (score, rating, categories, finding keys)
// or the error code. Never stored: the visitor's IP, the page content, the
// report. Rows older than RETENTION_DAYS are deleted (privacy policy: 12 months).
//
// Without DATABASE_URL (local development) nothing is stored. A failing
// database never fails a check: writes run after the response, errors are
// logged and dropped.
import pg from 'pg';
import type { CheckResult } from './check';

export const RETENTION_DAYS = 365;

export interface CheckRecord {
  url: string;
  status: 'ok' | 'error';
  cached: boolean;
  durationMs?: number;
  result?: CheckResult;
  errorCode?: string;
}

/** The row as it goes into online_checks (exported for tests). */
export function toRow(r: CheckRecord) {
  const res = r.result;
  let host = '';
  try {
    host = new URL(res?.finalUrl ?? r.url).hostname.replace(/^www\./, '');
  } catch {
    /* keep empty */
  }
  return {
    url: r.url,
    final_url: res?.finalUrl ?? null,
    host,
    status: r.status,
    error_code: r.errorCode ?? null,
    cached: r.cached,
    duration_ms: r.durationMs ?? null,
    score: res?.totalScore ?? null,
    rating_level: res?.rating.level ?? null,
    page_type: res?.pageType ?? null,
    // Keyed like the extension's anonymous analytics (analyses.categories)
    categories: res ? Object.fromEntries(res.categories.map((c) => [c.key, c.score])) : null,
    findings: res ? res.findings.map((f) => f.key) : null,
  };
}

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS online_checks (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    url TEXT NOT NULL,
    final_url TEXT,
    host TEXT NOT NULL,
    status TEXT NOT NULL,
    error_code TEXT,
    cached BOOLEAN NOT NULL DEFAULT false,
    duration_ms INTEGER,
    score REAL,
    rating_level TEXT,
    page_type TEXT,
    categories JSONB,
    findings TEXT[]
  );
  CREATE INDEX IF NOT EXISTS idx_online_checks_created ON online_checks (created_at);
  CREATE INDEX IF NOT EXISTS idx_online_checks_host ON online_checks (host);
`;

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;

export function initDb(connectionString = process.env.DATABASE_URL): void {
  if (!connectionString) {
    console.log('DATABASE_URL not set: online checks are not stored');
    return;
  }
  pool = new pg.Pool({ connectionString, max: 3 });
  pool.on('error', (err) => console.error('db pool error:', err.message));
  ready = pool
    .query(MIGRATION)
    .then(() => purgeOld())
    .catch((err) => console.error('db migration failed:', err.message));
  // Retention runs once a day
  setInterval(() => void purgeOld(), 24 * 60 * 60 * 1000).unref();
}

async function purgeOld(): Promise<void> {
  if (!pool) return;
  try {
    const res = await pool.query(`DELETE FROM online_checks WHERE created_at < now() - ($1 || ' days')::interval`, [String(RETENTION_DAYS)]);
    if (res.rowCount) console.log(`retention: deleted ${res.rowCount} online checks`);
  } catch (err) {
    console.error('retention failed:', (err as Error).message);
  }
}

/** Fire and forget: never throws, never delays the response. */
export function recordCheck(record: CheckRecord): void {
  if (!pool || !ready) return;
  const row = toRow(record);
  const p = pool;
  void ready
    .then(() =>
      p.query(
        `INSERT INTO online_checks (url, final_url, host, status, error_code, cached, duration_ms, score, rating_level, page_type, categories, findings)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [row.url, row.final_url, row.host, row.status, row.error_code, row.cached, row.duration_ms, row.score, row.rating_level, row.page_type, row.categories, row.findings]
      )
    )
    .catch((err) => console.error('recording a check failed:', err.message));
}
