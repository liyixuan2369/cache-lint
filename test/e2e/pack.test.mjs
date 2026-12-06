/**
 * Packaging smoke test (SPEC "definition of done" #5).
 *
 * Delegates to scripts/verify-pack.sh so `npm test` covers the published artifact too:
 * the script packs the tree, unpacks it into a temp dir and runs the packaged bin.
 * The script itself prints SKIP (and exits 0) when npm is unavailable, so this test is
 * safe on a machine without npm.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(ROOT, 'scripts', 'verify-pack.sh');
const CLI = join(ROOT, 'dist', 'cli.js');

test('pack: scripts/verify-pack.sh packs the tarball and runs the packaged cli', (t) => {
  if (!existsSync(SCRIPT)) {
    t.skip('scripts/verify-pack.sh not found — packaging verification is the qa-dev deliverable');
    return;
  }
  if (!existsSync(CLI)) {
    assert.fail(`missing ${CLI} — run the build before the packaging check`);
  }

  const result = spawnSync('bash', [SCRIPT], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env },
  });

  assert.equal(result.error, undefined, `could not spawn verify-pack.sh: ${result.error?.message}`);
  assert.equal(
    result.status,
    0,
    `verify-pack.sh failed (exit ${result.status})\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`,
  );
  assert.match(result.stdout, /PASS|SKIP/, 'verify-pack.sh must report PASS (or SKIP without npm)');
});
