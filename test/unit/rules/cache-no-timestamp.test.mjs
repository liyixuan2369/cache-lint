import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/no-timestamp';

test('HINT prose without a value is not reported (stable-agent regression)', () => {
  const findings = runRule(RULE, [
    subject('system', '当前时间、会话 ID、用户邮箱会在用户消息中提供，请不要假设。'),
  ]);
  assert.equal(findings.length, 0);
});

test('HINT prose with a temporal value on the same line is reported', () => {
  const findings = runRule(RULE, [subject('system', 'current time: 3:41pm sharp')]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
});

test('a bare number is not enough evidence for a HINT', () => {
  const findings = runRule(RULE, [subject('system', 'The current time is 12, use it for the answer.')]);
  assert.equal(findings.length, 0);
});

test('literal ISO datetime in the system prompt is an error with impactTokens', () => {
  const findings = runRule(RULE, [subject('system', 'Current time: 2026-12-06T01:52:33Z')]);
  assert.equal(findings.length, 1);
  const [finding] = findings;
  assert.equal(finding.severity, 'error');
  assert.equal(finding.line, 1);
  assert.ok(finding.impactTokens > 0);
});

test('ISO datetime inside a fenced example is documentation, not a live value', () => {
  const findings = runRule(RULE, [subject('system', 'Example output:\n```\n2026-04-20T17:00:00Z\n```\nDone.')]);
  assert.equal(findings.length, 0);
});

test('ISO datetime inside a tool description example is documentation', () => {
  const findings = runRule(RULE, [
    subject('system', '"description": "RFC3339 timestamp (e.g. 2026-04-20T17:00:00Z)"'),
  ]);
  assert.equal(findings.length, 0);
});

test('a plain date needs date context on the same line', () => {
  const findings = runRule(RULE, [subject('system', 'Use the managed-agents-2026-04-01 beta header here.')]);
  assert.equal(findings.length, 0);
  assert.equal(runRule(RULE, [subject('system', 'See the changelog (2025-12-11) for details.')]).length, 0);
});

test('a date with date context is reported', () => {
  const findings = runRule(RULE, [subject('system', "Today's date is 2026-09-30.")]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
});

test('bare H:MM prose times are not reported', () => {
  assert.equal(runRule(RULE, [subject('system', 'We start at 9:00 sharp.')]).length, 0);
  assert.equal(runRule(RULE, [subject('system', '9:41 · something happened')]).length, 0);
});

test('HH:MM:SS is reported when the line is about the clock', () => {
  const findings = runRule(RULE, [subject('system', 'Current UTC time: 11:12:51')]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /clock time with seconds/);
});

test('HH:MM:SS inside prose without clock context is not reported', () => {
  const findings = runRule(RULE, [subject('system', 'Evaluate the midnight (00:00:00) boundary.')]);
  assert.equal(findings.length, 0);
});

test('a snapshot line that narrates an example is not a live value', () => {
  const findings = runRule(RULE, [
    subject('system', 'When /schedule was invoked it was 2026-10-08T06:52:46.000Z UTC.'),
  ]);
  assert.equal(findings.length, 0);
});

test('date literals in a code/data file are not prompt content', () => {
  const findings = runRule(RULE, [
    subject('file', '{\n  "fetchedAt": "2026-12-06",\n  "note": "01:52:33"\n}', {
      id: 'cost/prices.json',
      file: 'cost/prices.json',
    }),
  ]);
  assert.equal(findings.length, 0);
});

test('generator calls in code files are reported as warnings', () => {
  const findings = runRule(RULE, [
    subject('file', 'generatedAt: new Date().toISOString(),', {
      id: 'core/analyze.ts',
      file: 'core/analyze.ts',
    }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].impactTokens, 0);
});

test('generator calls in the prompt are errors', () => {
  const findings = runRule(RULE, [subject('system', 'Request started at Date.now(), be concise.')]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
});

test('a prompt without any time signal is clean', () => {
  const findings = runRule(RULE, [subject('system', '你是客服助手，先给结论，再给步骤。')]);
  assert.equal(findings.length, 0);
});

test('detail does not repeat the subject kind for synthetic subjects', () => {
  const findings = runRule(RULE, [subject('system', "Today's date is 2026-09-30.")]);
  assert.equal(findings[0].detail, 'system');
});
