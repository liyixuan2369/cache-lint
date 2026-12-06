/**
 * Build the zero-network browser bundle for the cache-lint demo page.
 *
 *   node scripts/build-web.mjs
 *
 * src/browser.ts -> web/cache-lint.js, a single IIFE that exposes
 * `window.__CacheLint` (and `window.CacheLint`). No minification on purpose:
 * the bundle is a reading artifact for anyone who opens the page and wants to
 * check that "全部在本地计算" is actually true.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
const entry = resolve(root, 'src/browser.ts');
const outdir = resolve(root, 'web');
const outfile = resolve(outdir, 'cache-lint.js');

function fail(message) {
  process.stderr.write(`\n✗ build-web failed: ${message}\n\n`);
  process.exit(1);
}

let esbuild;
try {
  esbuild = await import('esbuild');
} catch (error) {
  fail(
    'esbuild is not installed.\n' +
      '  The demo page is built with esbuild (a devDependency):\n' +
      '      npm install\n' +
      '  Then re-run:\n' +
      '      npm run build:web\n' +
      `  (import error: ${error?.message ?? error})`,
  );
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));

mkdirSync(outdir, { recursive: true });

try {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'iife',
    globalName: '__CacheLint',
    platform: 'browser',
    target: 'es2020',
    minify: false,
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
  });
} catch (error) {
  fail(error?.message ?? String(error));
}

const stamp = new Date().toISOString();
appendFileSync(
  outfile,
  `\n// cache-lint web bundle v${pkg.version} · ${stamp} · zero network, zero runtime deps\n`,
);

const bytes = statSync(outfile).size;
process.stdout.write(
  `✓ web/cache-lint.js  ${formatBytes(bytes)}  (esbuild ${esbuild.version}, iife, target es2020)\n`,
);
