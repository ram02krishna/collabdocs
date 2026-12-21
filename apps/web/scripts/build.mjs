import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const tscBin = require.resolve('typescript/bin/tsc');

// Ensure workspace package dependencies are built when Vercel builds inside apps/web directly.
for (const pkg of ['packages/shared', 'packages/crdt']) {
  const distIndex = path.join(repoRoot, pkg, 'dist', 'index.js');
  if (!fs.existsSync(distIndex)) {
    const depBuild = spawnSync(process.execPath, [tscBin, '-p', 'tsconfig.json'], {
      cwd: path.join(repoRoot, pkg),
      stdio: 'inherit',
    });
    if (depBuild.status !== 0) {
      process.exit(depBuild.status ?? 1);
    }
  }
}

const nextBin = require.resolve('next/dist/bin/next');

const result = spawnSync(process.execPath, [nextBin, 'build'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'production',
  },
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
