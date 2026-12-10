// Where brands and runs live. Two implementations behind one interface:
//
//   - Postgres when DATABASE_URL is set (the server).
//   - A folder otherwise (local development): <brand>.json per brand and
//     <brand>/<run>.json per run, the layout `geo visibility` reads and
//     writes too. VISIBILITY_DIR names it, default ../../visibility-runs.
import 'server-only';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { labelQuestions, parseVisibilityConfig, parseVisibilitySnapshot, type VisibilityConfig, type VisibilitySnapshot } from '@core/visibility';
import { RUN_RE, SLUG_RE } from '@core/visibility-forms';

export interface StoredRun {
  id: string;
  snapshot: VisibilitySnapshot;
}

export interface StoredBrand {
  slug: string;
  config: VisibilityConfig;
}

/** A job's state, kept so that a restart does not lose answers already paid for. */
export interface Checkpoint {
  id: string;
  slug: string;
  updatedAt: string;
  data: unknown;
}

export interface Store {
  listBrands(): Promise<StoredBrand[]>;
  getBrand(slug: string): Promise<VisibilityConfig | null>;
  /** False when the brand exists already. */
  createBrand(slug: string, config: VisibilityConfig): Promise<boolean>;
  saveBrand(slug: string, config: VisibilityConfig): Promise<void>;
  /** Runs of a brand, oldest first; question labels follow the brand's current config. */
  listRuns(slug: string): Promise<StoredRun[]>;
  saveRun(slug: string, id: string, snapshot: VisibilitySnapshot): Promise<void>;
  putCheckpoint(checkpoint: Checkpoint): Promise<void>;
  dropCheckpoint(id: string): Promise<void>;
  listCheckpoints(): Promise<Checkpoint[]>;
}

const labelled = (runs: StoredRun[], config: VisibilityConfig | null): StoredRun[] =>
  runs.map((r) => ({ id: r.id, snapshot: config ? labelQuestions(r.snapshot, config) : r.snapshot })).sort((a, b) => a.snapshot.createdAt.localeCompare(b.snapshot.createdAt));

function fileStore(dir: string): Store {
  const brandFile = (slug: string) => join(dir, `${slug}.json`);
  const jobsDir = join(dir, '.jobs');
  const read = (slug: string): VisibilityConfig | null => {
    try {
      return parseVisibilityConfig(readFileSync(/*turbopackIgnore: true*/ brandFile(slug), 'utf8'), slug);
    } catch {
      return null;
    }
  };
  return {
    async listBrands() {
      if (!existsSync(/*turbopackIgnore: true*/ dir)) return [];
      return readdirSync(/*turbopackIgnore: true*/ dir)
        .filter((f) => f.endsWith('.json') && SLUG_RE.test(f.slice(0, -5)))
        .map((f) => ({ slug: f.slice(0, -5), config: read(f.slice(0, -5)) }))
        .filter((b): b is StoredBrand => b.config !== null)
        .sort((a, b) => a.config.brand.name.localeCompare(b.config.brand.name));
    },
    async getBrand(slug) {
      return SLUG_RE.test(slug) ? read(slug) : null;
    },
    async createBrand(slug, config) {
      if (existsSync(/*turbopackIgnore: true*/ brandFile(slug))) return false;
      mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
      writeFileSync(/*turbopackIgnore: true*/ brandFile(slug), JSON.stringify(config, null, 2));
      return true;
    },
    async saveBrand(slug, config) {
      mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
      writeFileSync(/*turbopackIgnore: true*/ brandFile(slug), JSON.stringify(config, null, 2));
    },
    async listRuns(slug) {
      const folder = join(dir, slug);
      if (!SLUG_RE.test(slug) || !existsSync(/*turbopackIgnore: true*/ folder)) return [];
      const runs: StoredRun[] = [];
      for (const file of readdirSync(/*turbopackIgnore: true*/ folder)) {
        if (!file.endsWith('.json') || !RUN_RE.test(file.slice(0, -5))) continue;
        try {
          runs.push({ id: file.slice(0, -5), snapshot: parseVisibilitySnapshot(readFileSync(/*turbopackIgnore: true*/ join(folder, file), 'utf8'), file) });
        } catch {
          // Not a run; leave foreign files alone.
        }
      }
      return labelled(runs, read(slug));
    },
    async saveRun(slug, id, snapshot) {
      mkdirSync(/*turbopackIgnore: true*/ join(dir, slug), { recursive: true });
      writeFileSync(/*turbopackIgnore: true*/ join(dir, slug, `${id}.json`), JSON.stringify(snapshot, null, 2));
    },
    async putCheckpoint(checkpoint) {
      mkdirSync(/*turbopackIgnore: true*/ jobsDir, { recursive: true });
      writeFileSync(/*turbopackIgnore: true*/ join(jobsDir, `${checkpoint.id}.json`), JSON.stringify(checkpoint));
    },
    async dropCheckpoint(id) {
      rmSync(/*turbopackIgnore: true*/ join(jobsDir, `${id}.json`), { force: true });
    },
    async listCheckpoints() {
      if (!existsSync(/*turbopackIgnore: true*/ jobsDir)) return [];
      return readdirSync(/*turbopackIgnore: true*/ jobsDir)
        .filter((f) => f.endsWith('.json'))
        .flatMap((f) => {
          try {
            return [JSON.parse(readFileSync(/*turbopackIgnore: true*/ join(jobsDir, f), 'utf8')) as Checkpoint];
          } catch {
            return [];
          }
        });
    },
  };
}

const MIGRATION = `
  CREATE TABLE IF NOT EXISTS visibility_brands (
    slug TEXT PRIMARY KEY,
    config JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS visibility_runs (
    brand_slug TEXT NOT NULL REFERENCES visibility_brands(slug) ON DELETE CASCADE,
    id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    snapshot JSONB NOT NULL,
    PRIMARY KEY (brand_slug, id)
  );
  CREATE TABLE IF NOT EXISTS visibility_checkpoints (
    id TEXT PRIMARY KEY,
    brand_slug TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    data JSONB NOT NULL
  );
`;

function pgStore(url: string): Store {
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  let ready: Promise<unknown> | null = null;
  const db = async () => {
    ready ??= pool.query(MIGRATION).catch((err) => {
      ready = null;
      throw err;
    });
    await ready;
    return pool;
  };
  const config = (value: unknown, slug: string) => parseVisibilityConfig(JSON.stringify(value), slug);
  const getBrand = async (slug: string) => {
    const { rows } = await (await db()).query('SELECT config FROM visibility_brands WHERE slug = $1', [slug]);
    return rows[0] ? config(rows[0].config, slug) : null;
  };
  return {
    async listBrands() {
      const { rows } = await (await db()).query('SELECT slug, config FROM visibility_brands');
      return rows.map((r) => ({ slug: r.slug as string, config: config(r.config, r.slug) })).sort((a, b) => a.config.brand.name.localeCompare(b.config.brand.name));
    },
    getBrand,
    async createBrand(slug, value) {
      const result = await (await db()).query('INSERT INTO visibility_brands (slug, config) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING', [slug, JSON.stringify(value)]);
      return result.rowCount === 1;
    },
    async saveBrand(slug, value) {
      await (await db()).query('INSERT INTO visibility_brands (slug, config) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET config = EXCLUDED.config, updated_at = now()', [slug, JSON.stringify(value)]);
    },
    async listRuns(slug) {
      const { rows } = await (await db()).query('SELECT id, snapshot FROM visibility_runs WHERE brand_slug = $1', [slug]);
      const runs = rows.map((r) => ({ id: r.id as string, snapshot: parseVisibilitySnapshot(JSON.stringify(r.snapshot), r.id) }));
      return labelled(runs, await getBrand(slug));
    },
    async saveRun(slug, id, snapshot) {
      await (await db()).query(
        'INSERT INTO visibility_runs (brand_slug, id, created_at, snapshot) VALUES ($1, $2, $3, $4) ON CONFLICT (brand_slug, id) DO UPDATE SET snapshot = EXCLUDED.snapshot',
        [slug, id, snapshot.createdAt, JSON.stringify(snapshot)]
      );
    },
    async putCheckpoint(c) {
      await (await db()).query(
        'INSERT INTO visibility_checkpoints (id, brand_slug, updated_at, data) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET updated_at = EXCLUDED.updated_at, data = EXCLUDED.data',
        [c.id, c.slug, c.updatedAt, JSON.stringify(c.data)]
      );
    },
    async dropCheckpoint(id) {
      await (await db()).query('DELETE FROM visibility_checkpoints WHERE id = $1', [id]);
    },
    async listCheckpoints() {
      const { rows } = await (await db()).query('SELECT id, brand_slug, updated_at, data FROM visibility_checkpoints');
      return rows.map((r) => ({ id: r.id, slug: r.brand_slug, updatedAt: new Date(r.updated_at).toISOString(), data: r.data }));
    },
  };
}

const globals = globalThis as { __visibilityStore?: Store };

export function store(): Store {
  globals.__visibilityStore ??= process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : fileStore(resolve(/*turbopackIgnore: true*/ process.env.VISIBILITY_DIR ?? join(/*turbopackIgnore: true*/ process.cwd(), '..', '..', 'visibility-runs')));
  return globals.__visibilityStore;
}
