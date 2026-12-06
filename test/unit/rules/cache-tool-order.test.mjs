import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/tool-order';
const tools = (list) => subject('tools', JSON.stringify(list, null, 2));

test('duplicate tool names are an error', () => {
  const findings = runRule(RULE, [tools([{ name: 'search_orders' }, { name: 'search_orders' }])]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.match(findings[0].message, /Duplicate tool names/);
});

test('unsorted tool definitions are an info', () => {
  const findings = runRule(RULE, [tools([{ name: 'search_orders' }, { name: 'create_refund' }])]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'info');
  assert.match(findings[0].message, /not in a stable/);
});

test('sorted unique tool definitions are clean', () => {
  const findings = runRule(RULE, [tools([{ name: 'create_refund' }, { name: 'search_orders' }])]);
  assert.equal(findings.length, 0);
});

test('a tool list derived from an unordered container is reported in code', () => {
  const findings = runRule(RULE, [
    subject('file', 'const toolDefs = Object.keys(registry).map((name) => ({ name }));', {
      id: 'agent.ts',
      file: 'agent.ts',
    }),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
});
