#!/usr/bin/env node
/**
 * Build without relying on node_modules/.bin — npm install can be flaky on restricted
 * networks, and the repo must stay buildable as long as `typescript` is on disk.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = resolve(root, 'node_modules/typescript/bin/tsc');

if (!existsSync(tsc)) {
  console.error('error: typescript not found. Run `npm install`, or `npm i -g typescript`.');
  process.exit(1);
}

const result = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
});
if (result.status !== 0) process.exit(result.status ?? 1);

// prices.json is imported as JSON at runtime; tsc does not always copy it.
const from = resolve(root, 'src/cost/prices.json');
const to = resolve(root, 'dist/cost/prices.json');
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);

const bin = resolve(root, 'dist/cli.js');
if (existsSync(bin)) chmodSync(bin, 0o755);

console.log('build ok → dist/');
