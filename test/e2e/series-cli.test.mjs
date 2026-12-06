import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const cli = resolve(root, 'dist/cli.js');

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
}

test('cli: a .jsonl request log is analysed as a series', () => {
  const result = run(['examples/request-log.jsonl', '--no-color']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /请求日志/);
  assert.match(result.stdout, /次请求/);
  assert.match(result.stdout, /缓存天花板/);
});

test('cli: series mode emits machine-readable fields', () => {
  const result = run(['examples/request-log.jsonl', '--json']);
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout);
  assert.ok(parsed.series, 'series block missing');
  assert.equal(parsed.series.requests, 20);
  assert.ok(parsed.series.ceiling >= 0 && parsed.series.ceiling <= 1);
  assert.ok(parsed.series.commonTokens <= parsed.series.maxTokens);
  assert.equal(parsed.series.stabilityByRequest.length, 20);
  assert.ok(parsed.findings.some((f) => f.ruleId === 'cache/series-instability'));
});

test('cli: a .json array of payloads is also treated as a series', () => {
  const result = run(['examples/request-log.json', '--json']);
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.series.requests, 5);
  assert.ok(parsed.series.ceiling > 0);
});

test('cli: series mode still prices the waste', () => {
  const result = run(['examples/request-log.jsonl', '--json', '--calls', '2000', '--model', 'DeepSeek-V4-Pro']);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.model, 'DeepSeek-V4-Pro');
  assert.ok(parsed.cost.wastedTokensPerCall > 0);
  assert.ok(parsed.cost.wastedPerMonth > 0);
});
