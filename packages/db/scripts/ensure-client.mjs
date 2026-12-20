import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
const clientEntry = require.resolve('@prisma/client');
const generatedTypes = path.resolve(path.dirname(clientEntry), '../../.prisma/client/index.d.ts');

const needsGenerate =
  !fs.existsSync(generatedTypes) ||
  fs.statSync(schemaPath).mtimeMs > fs.statSync(generatedTypes).mtimeMs;

if (needsGenerate) {
  const prismaCli = require.resolve('prisma/build/index.js');
  const res = spawnSync(process.execPath, [prismaCli, 'generate', '--schema', schemaPath], {
    stdio: 'inherit',
  });
  process.exit(res.status ?? 1);
}
