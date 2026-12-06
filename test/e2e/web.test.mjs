/**
 * Smoke tests for the browser demo (web/).
 *
 * The demo is owned by web-dev and only needs to satisfy SPEC "definition of done" #6:
 * a page that lints pasted text in the browser with no network access. These tests stay
 * deliberately shallow — they check the shipped artifacts exist and stay self-contained.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = join(ROOT, 'web', 'index.html');
const BUNDLE = join(ROOT, 'web', 'cache-lint.js');

const missing = [INDEX, BUNDLE].filter((path) => !existsSync(path));
const SKIP =
  missing.length > 0
    ? `web demo not built yet (missing ${missing.map((p) => p.slice(ROOT.length + 1)).join(', ')}) — run npm run build:web`
    : false;

test('web demo: index.html and the bundled linter both exist', { skip: SKIP }, () => {
  for (const path of [INDEX, BUNDLE]) {
    assert.ok(existsSync(path), `${path} should exist`);
    assert.ok(statSync(path).size > 0, `${path} should not be empty`);
  }

  const html = readFileSync(INDEX, 'utf8');
  assert.match(html, /<html[\s>]/i);
  assert.match(html, /<script[\s>]/i);
  assert.ok(html.includes('cache-lint.js'), 'index.html should load the bundled linter');
});

test('web demo: the bundle exposes lintText', { skip: SKIP }, () => {
  const bundle = readFileSync(BUNDLE, 'utf8');
  assert.ok(bundle.includes('lintText'), 'bundle must export lintText');
});

test('web demo: no external scripts (the demo must work offline)', { skip: SKIP }, () => {
  const html = readFileSync(INDEX, 'utf8');
  const externalScripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/gi)]
    .map((match) => match[1])
    .filter((src) => /^(https?:)?\/\//i.test(src));

  assert.deepEqual(externalScripts, [], 'the web demo must not load third-party scripts');
});

test('web demo: the bundle has no runtime import statements', { skip: SKIP }, () => {
  const bundle = readFileSync(BUNDLE, 'utf8');
  // A browser bundle cannot resolve bare ESM specifiers or node: builtins at runtime.
  assert.ok(!/(^|\n)\s*import\s+[^(]/m.test(bundle), 'bundle must not keep ESM import statements');
  assert.ok(!bundle.includes('node:fs'), 'bundle must not reference node builtins');
});
