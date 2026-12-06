import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/prefix-drift';
const prefix = (stability) => ({
  commonPrefixChars: Math.round(20 * stability),
  minLength: 20,
  divergeAt: Math.round(20 * stability),
  divergeLine: 2,
  divergeText: '当前时间：2026-12-06 01:52:33',
  stableTokens: Math.round(20 * stability),
  totalTokens: 20,
  stability,
  unstableTokens: Math.round(20 * (1 - stability)),
});

test('a low-stability prefix is an error', () => {
  const findings = runRule(RULE, [subject('system', 'a\nb')], { prefix: prefix(0.5) });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.equal(findings[0].impactTokens, 10);
  assert.match(findings[0].message, /50%/);
});

test('a stable prefix produces no finding', () => {
  assert.equal(runRule(RULE, [subject('system', 'a\nb')], { prefix: prefix(0.99) }).length, 0);
});

test('no diff means no prefix report', () => {
  assert.equal(runRule(RULE, [subject('system', 'a\nb')]).length, 0);
});
