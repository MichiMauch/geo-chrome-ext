// The page analysis behind "Seiten analysieren", in a process of its own.
//
// The analysis needs browser globals (window, document) and its own fetch.
// Installed in this server they would change how every page is rendered, so
// the work goes to the command line built from the same code:
// `geo visibility evidence <run.json>`. GEO_CLI names it, default
// ../../dist-cli/geo.mjs (npm run build:cli in the repository).
import 'server-only';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseVisibilitySnapshot, type Evidence, type VisibilitySnapshot } from '@core/visibility';
import { fake } from './engine';

const cliPath = () => resolve(/*turbopackIgnore: true*/ process.env.GEO_CLI ?? join(/*turbopackIgnore: true*/ process.cwd(), '..', '..', 'dist-cli', 'geo.mjs'));

export function evidenceAvailable(): boolean {
  return existsSync(/*turbopackIgnore: true*/ cliPath());
}

export function collectEvidenceIsolated(snapshot: VisibilitySnapshot, onPage: (url: string, done: number, total: number) => void): Promise<Evidence> {
  const cli = cliPath();
  if (!existsSync(/*turbopackIgnore: true*/ cli)) return Promise.reject(new Error('Die Seitenanalyse ist auf diesem Server nicht eingerichtet (dist-cli/geo.mjs fehlt).'));
  const dir = mkdtempSync(/*turbopackIgnore: true*/ join(tmpdir(), 'geo-evidence-'));
  const file = join(dir, 'run.json');
  writeFileSync(/*turbopackIgnore: true*/ file, JSON.stringify(snapshot));
  return new Promise<Evidence>((done, fail) => {
    const child = spawn(process.execPath, [cli, 'visibility', 'evidence', file, ...(fake ? ['--no-judge'] : [])], {
      // Outside this machine every page is fetched with the guards of the check service.
      env: { ...process.env, ...(process.env.NODE_ENV === 'production' ? { GEO_SAFE_FETCH: '1' } : {}) },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let tail = '';
    let buffer = '';
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const hit = /^\[(\d+)\/(\d+)\] (.+)$/.exec(line.trim());
        if (hit) onPage(hit[3], Number(hit[1]), Number(hit[2]));
        else if (line.trim()) tail = line.trim().slice(0, 300);
      }
    });
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.on('error', fail);
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error(tail || `Die Seitenanalyse ist abgebrochen (Code ${code}).`);
        const evidence = parseVisibilitySnapshot(readFileSync(/*turbopackIgnore: true*/ file, 'utf8'), 'run.json').evidence;
        if (!evidence) throw new Error('Die Seitenanalyse hat nichts geliefert.');
        done(evidence);
      } catch (err) {
        fail(err);
      } finally {
        rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
      }
    });
  });
}
