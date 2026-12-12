import type { NextConfig } from 'next';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The app imports the measurement from ../../cli (and through it the page
// analysis from ../../src), so the repository is the root for bundling and
// for tracing the files of the standalone output.
const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const config: NextConfig = {
  output: 'standalone',
  // The demo (npm run dev:demo) builds into a folder of its own, so that it runs next to the real app.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  outputFileTracingRoot: repo,
  // Data and build output of the repository never belong in the image.
  outputFileTracingExcludes: { '*': ['visibility-runs/**', 'videos/**', 'corpus/**', 'store/**', 'dist/**', 'dist-lib/**', 'dist-server/**', 'test-results/**', '**/*.zip', '**/.env*'] },
  turbopack: { root: repo },
  serverExternalPackages: ['jsdom', 'pg', '@anthropic-ai/sdk'],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
