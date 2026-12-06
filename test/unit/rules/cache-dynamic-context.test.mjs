import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens } from '../../../dist/index.js';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/dynamic-context';

test('session and request placeholders are reported one finding per line', () => {
  const text = 'intro line\n会话 ID：{{session_id}}\n请求 ID：{{request_id}}\nend';
  const findings = runRule(RULE, [subject('system', text)]);
  assert.equal(findings.length, 2);
  assert.equal(findings[0].line, 2);
  assert.equal(findings[1].line, 3);
  assert.match(findings[0].message, /Volatile value \{\{session_id\}\}/);
  assert.equal(findings[0].severity, 'error');
});

test('several volatile values on one line become one merged finding', () => {
  const findings = runRule(RULE, [
    subject('system', '会话 {{session_id}} 请求 {{request_id}} 追踪 tr_9f2b71c4'),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /3 volatile values in the prefix/);
  assert.match(findings[0].message, /\{\{session_id\}\}/);
  assert.match(findings[0].message, /\{\{request_id\}\}/);
  assert.match(findings[0].message, /tr_9f2b71c4/);
});

test('user identity, demo email and tenant are merged without duplicates', () => {
  const findings = runRule(RULE, [
    subject('system', '用户：Alice Chen <alice@example.com>，租户：tenant_7f3a9c'),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /2 volatile values/);
  assert.match(findings[0].message, /alice@example\.com/);
  assert.match(findings[0].message, /tenant_7f3a9c/);
});

test('impactTokens starts at the line that carries the volatile value', () => {
  const text = 'stable instructions\ncontext: {{session_id}} trailing text';
  const findings = runRule(RULE, [subject('system', text)]);
  assert.equal(findings.length, 1);
  const lineStart = text.indexOf('context:');
  assert.equal(findings[0].impactTokens, estimateTokens(text.slice(lineStart)));
});

test('at most three findings per subject', () => {
  const lines = [];
  for (let i = 0; i < 6; i += 1) lines.push(`line ${i}: {{session_id}}`);
  const findings = runRule(RULE, [subject('system', lines.join('\n'))]);
  assert.equal(findings.length, 3);
});

test('stable prose about runtime values is not reported', () => {
  const findings = runRule(RULE, [
    subject('system', '当前时间、会话 ID、用户邮箱会在用户消息中提供，请不要假设。'),
  ]);
  assert.equal(findings.length, 0);
});

test('{{now}} belongs to cache/no-timestamp, not here', () => {
  const findings = runRule(RULE, [subject('system', '现在是 {{now}}\nBe concise.')]);
  assert.equal(findings.length, 0);
});

test('a placeholder inside inline code is documented, not live', () => {
  const findings = runRule(RULE, [subject('system', 'Holes use `{{ user.name }}` dotted lookups only.')]);
  assert.equal(findings.length, 0);
});

test('a brace type list in docs is not a placeholder', () => {
  const findings = runRule(RULE, [subject('system', 'type: {{user, feedback, project, reference}}')]);
  assert.equal(findings.length, 0);
});

test('first rule wins: a line with timestamp and placeholder is reported by no-timestamp only', () => {
  const text = '请求 ID：{{request_id}} 时间 2026-12-06 01:52:33';
  assert.equal(runRule('cache/no-timestamp', [subject('system', text)]).length, 1);
  assert.equal(runRule(RULE, [subject('system', text)]).length, 0);
});

test('the line is reported here when cache/no-timestamp is disabled', () => {
  const text = '请求 ID：{{request_id}} 时间 2026-12-06 01:52:33';
  const findings = runRule(RULE, [subject('system', text)], {
    rules: { 'cache/no-timestamp': 'off' },
  });
  assert.equal(findings.length, 1);
});

test('template interpolation in code is detected', () => {
  const findings = runRule(RULE, [
    subject('file', 'const prompt = `Hello ${user.email}, welcome.`;', {
      id: 'prompt-builder.ts',
      file: 'prompt-builder.ts',
    }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
});

test('a variable whose name merely starts with a keyword is not reported', () => {
  const findings = runRule(RULE, [
    subject('file', 'const label = `${requested}`;', { id: 'cli.ts', file: 'cli.ts' }),
  ]);
  assert.equal(findings.length, 0);
});
