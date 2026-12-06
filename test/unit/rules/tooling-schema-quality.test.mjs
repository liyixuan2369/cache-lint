import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'tooling/schema-quality';
const toolsSubject = (tools) => subject('tools', JSON.stringify(tools, null, 2));
const healthyParameters = () => ({
  type: 'object',
  properties: { order_no: { type: 'string', description: '订单号' } },
  required: ['order_no'],
});

test('a missing description is reported as info without impactTokens', () => {
  const findings = runRule(RULE, [toolsSubject([{ name: 'a', parameters: healthyParameters() }])]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'info');
  assert.match(findings[0].message, /missing description/);
  assert.equal(findings[0].impactTokens, undefined);
});

test('idiomatic Chinese descriptions count double and pass (stable-agent regression)', () => {
  const findings = runRule(RULE, [
    toolsSubject([{ name: 'create_refund', description: '创建退款单', parameters: healthyParameters() }]),
  ]);
  assert.equal(findings.length, 0);
});

test('a two-character Chinese description is still too short', () => {
  const findings = runRule(RULE, [
    toolsSubject([{ name: 'a', description: '查询', parameters: healthyParameters() }]),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /too short/);
});

test('a one-word English description is too short', () => {
  const findings = runRule(RULE, [
    toolsSubject([{ name: 'a', description: 'Get data', parameters: healthyParameters() }]),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /too short/);
});

test('parameters that are not an object are reported', () => {
  const findings = runRule(RULE, [
    toolsSubject([{ name: 'a', description: 'Create a refund for an order', parameters: 'not-an-object' }]),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /expected an object/);
});

test('an empty required list with many parameters is reported', () => {
  const findings = runRule(RULE, [
    toolsSubject([
      {
        name: 'a',
        description: 'Create a refund for an order',
        parameters: {
          type: 'object',
          properties: {
            order_no: { type: 'string', description: '订单号' },
            amount: { type: 'number', description: '退款金额' },
            reason: { type: 'string', description: '退款原因' },
          },
          required: [],
        },
      },
    ]),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /"required" is empty while 3 parameters/);
});

test('parameters without a description are reported', () => {
  const findings = runRule(RULE, [
    toolsSubject([{ name: 'a', description: 'Create a refund for an order', parameters: healthyParameters() }]),
  ]);
  assert.equal(findings.length, 0);
  const undocumented = runRule(RULE, [
    toolsSubject([
      {
        name: 'a',
        description: 'Create a refund for an order',
        parameters: { type: 'object', properties: { order_no: { type: 'string' } }, required: ['order_no'] },
      },
    ]),
  ]);
  assert.equal(undocumented.length, 1);
  assert.match(undocumented[0].message, /without a description/);
});

test('a healthy tool schema produces no finding', () => {
  const findings = runRule(RULE, [
    toolsSubject([
      {
        name: 'create_refund',
        description: '创建退款单，并复述退款金额与到账时效',
        parameters: {
          type: 'object',
          properties: {
            order_no: { type: 'string', description: '订单号' },
            amount: { type: 'number', description: '退款金额' },
          },
          required: ['order_no', 'amount'],
        },
      },
    ]),
  ]);
  assert.equal(findings.length, 0);
});

test('no tools means no findings', () => {
  assert.equal(runRule(RULE, [subject('system', 'You are an agent.')]).length, 0);
});
