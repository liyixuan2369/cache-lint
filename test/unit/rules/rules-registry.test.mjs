import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtinRules, lint, subjectsFromSnapshot } from '../../../dist/index.js';

const EXPECTED_RULES = [
  'cache/dynamic-context',
  'cache/multi-system-message',
  'cache/no-random-id',
  'cache/no-timestamp',
  'cache/prefix-drift',
  'cache/retrieval-in-prefix',
  'cache/series-instability',
  'cache/signed-url',
  'cache/tool-order',
  'cache/unstable-iteration',
  'cost/huge-prefix',
  'tooling/schema-quality',
];

test('all twelve builtin rules are registered exactly once', () => {
  const ids = builtinRules.map((rule) => rule.id).sort();
  assert.deepEqual(ids, EXPECTED_RULES);
  assert.equal(new Set(ids).size, ids.length);
});

test('every rule id is kebab-case and matches its category prefix', () => {
  for (const rule of builtinRules) {
    assert.match(rule.id, /^(?:cache|cost|tooling|safety)\/[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.equal(rule.id.split('/')[0], rule.category);
    assert.ok(rule.title.length > 0);
    assert.ok(rule.description.length > 0);
  }
});

test('unstable example reports at least four findings', () => {
  const snapshot = readExample('unstable-agent');
  const result = lint({ target: '<example>', subjects: subjectsFromSnapshot(snapshot), snapshot });
  assert.ok(result.findings.length >= 4, `expected >= 4 findings, got ${result.findings.length}`);
  assert.ok(result.summary.errors >= 1);
});

test('stable example scores at least 90', () => {
  const snapshot = readExample('stable-agent');
  const result = lint({ target: '<example>', subjects: subjectsFromSnapshot(snapshot), snapshot });
  assert.ok(result.score >= 90, `expected score >= 90, got ${result.score}`);
  assert.equal(result.summary.errors, 0);
});

function readExample(name) {
  const url = new URL(`../../../examples/${name}/agent.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}
