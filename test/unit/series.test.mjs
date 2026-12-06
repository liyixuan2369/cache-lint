import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSeriesAnalysis } from '../../dist/index.js';

test('series: identical requests are 100% cacheable', () => {
  const prefix = 'You are a bot.\n'.repeat(10);
  const analysis = computeSeriesAnalysis([prefix, prefix, prefix]);
  assert.equal(analysis.requests, 3);
  assert.equal(analysis.ceiling, 1);
  assert.equal(analysis.medianStability, 1);
  assert.equal(analysis.commonTokens, analysis.maxTokens);
});

test('series: a volatile third line destroys almost everything', () => {
  const a = 'header one\nheader two\nline three\nbody\n'.repeat(1);
  const b = 'header one\nheader two\nline THREE\nbody\n';
  const c = 'header one\nheader two\nline three!\nbody\n';
  const analysis = computeSeriesAnalysis([a, b, c]);
  assert.equal(analysis.requests, 3);
  assert.ok(analysis.ceiling <= 0.8, `ceiling ${analysis.ceiling}`);
  assert.ok(analysis.commonTokens < analysis.maxTokens);
  assert.ok(analysis.worstPair.divergeLine >= 1);
});

test('series: median stability uses consecutive pairs', () => {
  const same = 'x'.repeat(200);
  const other = 'y'.repeat(200);
  const analysis = computeSeriesAnalysis([same, same, same, other]);
  assert.equal(analysis.requests, 4);
  // pairs: same/same = 1, same/same = 1, same/other = 0 -> median 1
  assert.equal(analysis.medianStability, 1);
  assert.equal(analysis.minStability, 0);
});

test('series: empty input never divides by zero', () => {
  const analysis = computeSeriesAnalysis([]);
  assert.equal(analysis.requests, 0);
  assert.equal(analysis.ceiling, 0);
  assert.ok(Number.isFinite(analysis.medianStability));
});
