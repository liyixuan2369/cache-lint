import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/multi-system-message';

test('two system messages in the snapshot are reported once', () => {
  const findings = runRule(RULE, [subject('messages', '[system] one\n[system] two\n[user] hi')], {
    snapshot: {
      messages: [
        { role: 'system', content: 'one' },
        { role: 'system', content: 'two' },
        { role: 'user', content: 'hi' },
      ],
    },
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].impactTokens, 0);
  assert.match(findings[0].message, /2 system messages/);
});

test('a single system message is fine', () => {
  const findings = runRule(RULE, [subject('messages', '[system] one\n[user] hi')], {
    snapshot: {
      messages: [
        { role: 'system', content: 'one' },
        { role: 'user', content: 'hi' },
      ],
    },
  });
  assert.equal(findings.length, 0);
});

test('serialized messages without a snapshot are still counted', () => {
  const findings = runRule(RULE, [subject('messages', '[system] one\n[system] two\n[user] hi')]);
  assert.equal(findings.length, 1);
});

test('a system message pushed inside a loop is reported', () => {
  const findings = runRule(RULE, [
    subject(
      'file',
      ['for (const turn of turns) {', "  messages.push({ role: 'system', content: turn.context });", '}'].join('\n'),
      { id: 'agent.ts', file: 'agent.ts' },
    ),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
});

test('pushing a user message inside a loop is not reported', () => {
  const findings = runRule(RULE, [
    subject(
      'file',
      ['for (const turn of turns) {', "  messages.push({ role: 'user', content: turn.text });", '}'].join('\n'),
      { id: 'agent.ts', file: 'agent.ts' },
    ),
  ]);
  assert.equal(findings.length, 0);
});
