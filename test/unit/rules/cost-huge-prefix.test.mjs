import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cost/huge-prefix';
const asciiTokens = (tokens) => 'a'.repeat(tokens * 4);

test('a cacheable prefix above 8000 tokens is reported as info', () => {
  const findings = runRule(RULE, [subject('system', asciiTokens(9000))]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'info');
  assert.equal(findings[0].impactTokens, 0);
  assert.equal(findings[0].subjectId, 'system');
  assert.match(findings[0].message, /~9000 tokens/);
});

test('exactly 8000 tokens stays below the threshold', () => {
  const findings = runRule(RULE, [subject('system', asciiTokens(8000))]);
  assert.equal(findings.length, 0);
});

test('system and tool tokens are counted together', () => {
  const findings = runRule(RULE, [subject('system', asciiTokens(5000)), subject('tools', asciiTokens(3001))]);
  assert.equal(findings.length, 1);
});

test('file-only scans never report a huge prefix', () => {
  const findings = runRule(RULE, [
    subject('file', asciiTokens(20000), { id: 'data.json', file: 'data.json' }),
  ]);
  assert.equal(findings.length, 0);
});
