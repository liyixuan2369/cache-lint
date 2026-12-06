/**
 * End-to-end tests for the CLI contract in SPEC.md.
 *
 * Every case spawns the *built* entry point (`dist/cli.js`) exactly like a user would.
 * Exit-0 assertions pass explicit `--min-score 0 --fail-on none` so they cannot be broken
 * by whatever the repo-level `cache-lint.config.json` happens to contain.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = join(ROOT, 'dist', 'cli.js');
const UNSTABLE = join(ROOT, 'examples', 'unstable-agent', 'agent.json');
const STABLE = join(ROOT, 'examples', 'stable-agent', 'agent.json');
const BEFORE = join(ROOT, 'examples', 'diff', 'before.json');
const AFTER = join(ROOT, 'examples', 'diff', 'after.json');

/** Neutralise policy flags so "expects exit 0" cases are independent of the repo config. */
const NO_POLICY = ['--min-score', '0', '--fail-on', 'none'];

const TMP = mkdtempSync(join(tmpdir(), 'cache-lint-e2e-'));

test.after(() => {
  rmSync(TMP, { recursive: true, force: true });
});

function run(args, options = {}) {
  assert.ok(existsSync(CLI), `missing build artifact: ${CLI} — run the build first`);
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 20_000,
    input: options.input,
  });
  assert.equal(result.error, undefined, `failed to spawn cli: ${result.error?.message}`);
  assert.equal(result.signal, null, 'cli must not be killed by a signal');
  assert.equal(typeof result.status, 'number', 'cli must exit with a code');
  return result;
}

function runJson(args, options = {}) {
  const argv = args.includes('--json') ? args : [...args, '--json'];
  const result = run(argv, options);
  assert.doesNotThrow(() => JSON.parse(result.stdout), 'stdout must be valid JSON');
  return { ...result, json: JSON.parse(result.stdout) };
}

// ---------------------------------------------------------------------------
// Usage-level commands
// ---------------------------------------------------------------------------

test('cli: no arguments exits 2 with a hint on stderr', () => {
  const result = run([]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /error/);
  assert.match(result.stderr, /--help/, 'stderr should point at --help');
  assert.equal(result.stdout.trim(), '');
});

test('cli: --help exits 0 and documents USAGE plus the main flags', () => {
  const result = run(['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /USAGE/);
  for (const flag of ['--json', '--markdown', '--badge', '--min-score', '--fail-on', '--list-rules']) {
    assert.ok(result.stdout.includes(flag), `help should mention ${flag}`);
  }
});

test('cli: --version prints a semantic version that matches package.json', () => {
  const result = run(['--version']);
  assert.equal(result.status, 0);
  const printed = result.stdout.trim();
  assert.match(printed, /^cache-lint \d+\.\d+\.\d+/);

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(printed, `cache-lint ${pkg.version}`);
});

test('cli: --list-rules prints "id severity title" for at least 8 rules', () => {
  const result = run(['--list-rules']);
  assert.equal(result.status, 0);

  const lines = result.stdout.split('\n').filter((line) => line.trim() !== '');
  assert.ok(lines.length >= 8, `expected >= 8 rules, got ${lines.length}:\n${result.stdout}`);

  const ids = new Set();
  for (const line of lines) {
    const [id, severity, ...title] = line.trim().split(/\s+/);
    assert.match(
      id,
      /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/,
      `rule id must look like "<category>/<slug>", got "${id}"`,
    );
    assert.ok(['error', 'warn', 'info'].includes(severity), `bad severity "${severity}" for ${id}`);
    assert.ok(title.join(' ').trim().length > 0, `rule ${id} has no title`);
    ids.add(id);
  }
  assert.equal(ids.size, lines.length, 'rule ids must be unique');
});

// ---------------------------------------------------------------------------
// Linting the bundled examples
// ---------------------------------------------------------------------------

test('cli: unstable example reports a score and a monthly waste estimate', () => {
  const result = run([UNSTABLE, ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('评分'), 'zh terminal report shows 评分');
  assert.ok(result.stdout.includes('预估浪费'), 'zh terminal report shows 预估浪费');
  assert.ok(result.stdout.includes(UNSTABLE), 'report names the analysed target');
});

test('cli: unstable example has at least one error finding (--fail-on error basis)', () => {
  const { json } = runJson([UNSTABLE, ...NO_POLICY]);
  assert.ok(json.findings.length >= 1, 'the unstable fixture must produce findings');
  assert.ok(
    json.findings.some((f) => f.severity === 'error'),
    'the unstable fixture must produce at least one error',
  );
  assert.equal(json.summary.errors >= 1, true);
});

test('cli: --json prints a machine-readable result with the full contract', () => {
  const { stdout, json } = runJson([UNSTABLE, ...NO_POLICY]);

  // output is exactly one JSON document
  assert.equal(stdout.trim().split('\n').filter((line) => line === '}').length, 1);

  assert.equal(json.tool.name, 'cache-lint');
  assert.match(json.tool.version, /^\d+\.\d+\.\d+/);
  assert.equal(json.target, UNSTABLE);
  assert.equal(typeof json.model, 'string');
  assert.ok(json.model.length > 0);
  assert.equal(typeof json.callsPerDay, 'number');
  assert.ok(json.callsPerDay > 0);
  assert.equal(typeof json.score, 'number');
  assert.ok(json.score >= 0 && json.score <= 100);
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(json.grade));
  assert.ok(Array.isArray(json.findings));
  assert.ok(!Number.isNaN(Date.parse(json.generatedAt)), 'generatedAt is an ISO timestamp');

  for (const key of ['errors', 'warnings', 'infos', 'rulesTriggered', 'totalFindings']) {
    assert.equal(typeof json.summary[key], 'number', `summary.${key}`);
  }
  assert.equal(
    json.summary.totalFindings,
    json.summary.errors + json.summary.warnings + json.summary.infos,
  );
  assert.equal(json.summary.totalFindings, json.findings.length);

  for (const finding of json.findings) {
    assert.equal(typeof finding.ruleId, 'string');
    assert.equal(typeof finding.title, 'string');
    assert.equal(typeof finding.message, 'string');
    assert.ok(['error', 'warn', 'info'].includes(finding.severity));
  }

  // the cost estimate is present because the fixture wastes tokens every call
  assert.ok(json.cost, 'cost estimate missing');
  assert.equal(json.cost.currency, 'CNY');
  assert.ok(json.cost.wastedTokensPerCall > 0);
  assert.ok(json.cost.wastedPerMonth > 0);
});

test('cli: --markdown emits a GitHub-flavoured report', () => {
  const result = run([UNSTABLE, '--markdown', ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('## cache-lint report'));
  assert.ok(result.stdout.includes('| # | severity | rule | finding | where | tokens at risk |'));
  assert.match(result.stdout, /\*\*Score \d+\/100 \([A-F]\)\*\*/);
  assert.ok(result.stdout.includes('Estimated waste'));
});

test('cli: --badge writes a standalone SVG file', () => {
  const badge = join(TMP, 'badge.svg');
  const result = run([UNSTABLE, '--badge', badge, ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(existsSync(badge), 'badge file was not written');

  const svg = readFileSync(badge, 'utf8').trim();
  assert.ok(svg.startsWith('<svg'), `badge should start with <svg, got: ${svg.slice(0, 40)}`);
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.match(svg, /width="\d+"/);
});

test('cli: --diff reports prefix stability between two snapshots', () => {
  const result = run(['--diff', BEFORE, AFTER, '--no-color', ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('前缀稳定性'), 'zh report shows 前缀稳定性');
  assert.match(result.stdout, /\d+%/, 'a stability percentage is printed');
});

test('cli: --diff --json exposes a prefix analysis object', () => {
  const { json } = runJson(['--diff', BEFORE, AFTER, ...NO_POLICY]);
  assert.ok(json.prefix, 'prefix analysis missing from --diff output');
  assert.equal(typeof json.prefix.stability, 'number');
  assert.ok(json.prefix.stability >= 0 && json.prefix.stability <= 1);
  assert.ok(json.prefix.totalTokens > 0);
  assert.equal(json.prefix.stableTokens + json.prefix.unstableTokens <= json.prefix.totalTokens, true);
  // the two recorded requests differ right after the timestamp, so very little survives
  assert.ok(json.prefix.stability < 1, 'differing snapshots cannot be 100% stable');
});

test('cli: --model selects the price row used for the cost estimate', () => {
  const { json } = runJson([UNSTABLE, '--model', 'DeepSeek-V4-Pro', ...NO_POLICY]);
  assert.equal(json.model, 'DeepSeek-V4-Pro');
  assert.ok(json.cost, 'cost estimate missing');
  assert.equal(json.cost.model, 'DeepSeek-V4-Pro');
});

test('cli: --calls overrides the daily call count', () => {
  const { json } = runJson([UNSTABLE, '--calls', '777', ...NO_POLICY]);
  assert.equal(json.callsPerDay, 777);
  if (json.cost) assert.equal(json.cost.callsPerDay, 777);
});

test('cli: --locale en switches the report language', () => {
  const result = run([UNSTABLE, '--locale', 'en', '--no-color', ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('score'));
  assert.ok(result.stdout.includes('Estimated waste'));
  assert.ok(!result.stdout.includes('评分'));
});

test('cli: --no-color produces output without ANSI escapes', () => {
  const result = run([UNSTABLE, '--no-color', ...NO_POLICY]);
  assert.equal(result.status, 0);
  assert.ok(!result.stdout.includes('\u001b'), 'ANSI escapes leaked into --no-color output');
});

// ---------------------------------------------------------------------------
// Stdin modes
// ---------------------------------------------------------------------------

test('cli: --stdin lints a bare system prompt', () => {
  const result = run(['--stdin', ...NO_POLICY], { input: '你是客服助手。\n当前时间：2026-12-06 01:52:33\n' });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('评分'));
  assert.ok(result.stdout.includes('<stdin>'));
});

test('cli: "-" is an alias for --stdin', () => {
  const result = run(['-', ...NO_POLICY], { input: 'stable prompt with no volatile parts\n' });
  assert.equal(result.status, 0);
  assert.ok(result.stdout.includes('<stdin>'));
});

// ---------------------------------------------------------------------------
// Policy exit codes and IO errors
// ---------------------------------------------------------------------------

test('cli: --min-score 100 fails a non-perfect report with exit 1', () => {
  const result = run([UNSTABLE, '--min-score', '100', '--fail-on', 'none']);
  assert.equal(result.status, 1);
});

test('cli: --min-score 0 never fails', () => {
  const result = run([UNSTABLE, '--min-score', '0', '--fail-on', 'none']);
  assert.equal(result.status, 0);
});

test('cli: --fail-on error exits 1 because the unstable example has an error', () => {
  const result = run([UNSTABLE, '--fail-on', 'error', '--min-score', '0']);
  assert.equal(result.status, 1);
});

test('cli: --fail-on none exits 0 even with errors present', () => {
  const result = run([UNSTABLE, '--fail-on', 'none', '--min-score', '0']);
  assert.equal(result.status, 0);
});

test('cli: --config reads thresholds from a config file', () => {
  const configPath = join(TMP, 'strict.config.json');
  writeFileSync(configPath, JSON.stringify({ minScore: 100, failOn: 'error', rules: {} }));

  const result = run([UNSTABLE, '--config', configPath]);
  assert.equal(result.status, 1, 'config minScore=100 must fail the run');
});

// ---------------------------------------------------------------------------
// Invalid arguments are usage errors: exit 2, an "error:" line, and a pointer to --help
// ---------------------------------------------------------------------------

/** Assert the CLI refused a bad invocation as a usage error rather than silently ignoring it. */
function assertUsageError(args, options, pattern, expectHelpHint = true) {
  const result = run(args, options);
  assert.equal(result.status, 2, `expected a usage error for ${args.join(' ')}, got ${result.status}`);
  assert.match(result.stderr, /error:\s/);
  assert.match(result.stderr, pattern);
  if (expectHelpHint) {
    // argument-parsing failures also point at the usage text
    assert.match(result.stderr, /--help/);
  }
  assert.equal(result.stdout.trim(), '', 'a usage error must not print a report');
  return result;
}

test('cli: an invalid --min-score value is a usage error (exit 2)', () => {
  assertUsageError([UNSTABLE, '--min-score', 'abc'], {}, /expects|requires/);
});

test('cli: an out-of-range --min-score is a usage error (exit 2)', () => {
  for (const value of ['-1', '101', '50.5abc']) {
    assertUsageError([UNSTABLE, '--min-score', value], {}, /expects|requires/);
  }
});

test('cli: an invalid --fail-on level is a usage error (exit 2)', () => {
  assertUsageError([UNSTABLE, '--fail-on', 'bogus'], {}, /expects|requires/);
  assertUsageError([UNSTABLE, '--fail-on', 'ERROR'], {}, /expects|requires/);
});

test('cli: an invalid --locale is a usage error (exit 2)', () => {
  assertUsageError([UNSTABLE, '--locale', 'fr'], {}, /expects|requires/);
});

test('cli: --calls must be a positive integer (exit 2)', () => {
  for (const value of ['0', '-5', 'abc', '1.5']) {
    assertUsageError([UNSTABLE, '--calls', value], {}, /expects|requires/);
  }
});

test('cli: --badge without a path is a usage error (exit 2)', () => {
  assertUsageError([UNSTABLE, '--badge'], {}, /requires|expects/);
  // a following flag is not a path either
  assertUsageError([UNSTABLE, '--badge', '--json'], {}, /requires|expects/);
});

test('cli: an unknown flag is a usage error (exit 2)', () => {
  const result = assertUsageError([UNSTABLE, '--definitely-not-a-flag'], {}, /unknown flag/);
  assert.match(result.stderr, /--definitely-not-a-flag/);
});

test('cli: an empty stdin prompt is a usage error (exit 2)', () => {
  // an empty prompt is rejected before linting (flag-parsing hints do not apply here)
  assertUsageError(['--stdin'], { input: '   \n' }, /empty input/, false);
  assertUsageError(['-'], { input: '' }, /empty input/, false);
});

test('cli: valid argument values are still accepted', () => {
  // guards against over-eager validation: every documented value must keep working
  for (const value of ['error', 'warn', 'info', 'none']) {
    const result = run([UNSTABLE, '--fail-on', value, '--min-score', '0']);
    assert.ok([0, 1].includes(result.status), `--fail-on ${value} must be accepted`);
    assert.ok(!result.stderr.includes('expects'), `--fail-on ${value} was rejected`);
  }
  for (const value of ['0', '100']) {
    const result = run([UNSTABLE, '--min-score', value, '--fail-on', 'none']);
    assert.ok([0, 1].includes(result.status), `--min-score ${value} must be accepted`);
  }
  for (const value of ['zh', 'en']) {
    const result = run([UNSTABLE, '--locale', value, '--min-score', '0', '--fail-on', 'none']);
    assert.equal(result.status, 0, `--locale ${value} must be accepted`);
  }
});

test('cli: a missing path is a usage error (exit 2)', () => {
  const result = run([join(ROOT, 'examples', 'does-not-exist.json')]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /error/);
  assert.equal(result.stdout.trim(), '');
});

test('cli: --diff rejects a file that is not an agent snapshot (exit 2)', () => {
  const bogus = join(TMP, 'not-a-snapshot.json');
  writeFileSync(bogus, JSON.stringify({ hello: 'world' }));
  const result = run(['--diff', BEFORE, bogus]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /not an agent snapshot/);
  assert.equal(result.stdout.trim(), '');
});


test('cli: stable example scores >= 90 (SPEC "definition of done" #3)', () => {
  const { json } = runJson([STABLE, ...NO_POLICY]);
  assert.ok(json.score >= 90, `expected >= 90, got ${json.score} (${json.grade})`);
  assert.ok(
    !json.findings.some((f) => f.severity === 'error'),
    'the stable fixture must not produce error findings',
  );
});

test('cli: unstable example produces at least 4 findings and a non-zero monthly waste (DoD #3)', () => {
  const { json } = runJson([UNSTABLE, ...NO_POLICY]);
  assert.ok(json.findings.length >= 4, `expected >= 4 findings, got ${json.findings.length}`);
  assert.ok(json.cost, 'cost estimate missing');
  assert.ok(json.cost.wastedPerMonth > 0);
});
