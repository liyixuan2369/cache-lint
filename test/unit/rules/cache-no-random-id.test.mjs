import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/no-random-id';

test('generator calls in the prompt are errors', () => {
  const findings = runRule(RULE, [
    subject('system', 'Trace: ${crypto.randomUUID()}\nYou are a support agent.'),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.ok(findings[0].impactTokens > 0);
});

test('an id field in prompt text is a warning', () => {
  const findings = runRule(RULE, [subject('system', 'session_id: abc-123\nYou are a support agent.')]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
});

test('generator calls in code files are warnings', () => {
  const findings = runRule(RULE, [
    subject('file', 'const id = nanoid();', { id: 'agent.ts', file: 'agent.ts' }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
});

test('id fields in code files are not reported', () => {
  const findings = runRule(RULE, [
    subject('file', 'const request_id = readInput();', { id: 'agent.ts', file: 'agent.ts' }),
  ]);
  assert.equal(findings.length, 0);
});

test('uuid() and Math.random() are both detected', () => {
  const findings = runRule(RULE, [
    subject('system', 'A request token uuid() and a sample Math.random() should never be here.'),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
});

test('plain prose without ids is clean', () => {
  const findings = runRule(RULE, [subject('system', '请先确认订单号，再说明退款时效。')]);
  assert.equal(findings.length, 0);
});
