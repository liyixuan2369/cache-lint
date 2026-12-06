/**
 * Unit tests for the cost layer: price lookup and CNY formatting.
 *
 * The price table is data that is periodically re-fetched, so assertions focus on the
 * lookup *contract* (exact / case-insensitive / fuzzy / fallback) and on the cost *math*,
 * both of which are stable across a table refresh.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findPrice,
  loadPrices,
  suggestModels,
  estimateCost,
  formatCny,
  DEFAULT_MODEL,
} from '../../dist/index.js';

// ---------------------------------------------------------------------------
// findPrice
// ---------------------------------------------------------------------------

test('findPrice: exact id wins', () => {
  const price = findPrice('DeepSeek-V4-Pro');
  assert.equal(price.id, 'DeepSeek-V4-Pro');
  assert.equal(typeof price.input, 'number');
  assert.equal(typeof price.output, 'number');
});

test('findPrice: matching is case-insensitive', () => {
  const canonical = findPrice('DeepSeek-V4-Pro');
  assert.equal(findPrice('deepseek-v4-pro').id, canonical.id);
  assert.equal(findPrice('DEEPSEEK-V4-PRO').id, canonical.id);
  assert.equal(findPrice('dEePsEeK-v4-pRo').id, canonical.id);
});

test('findPrice: fuzzy substring match resolves to a real catalogue row', () => {
  const fuzzy = findPrice('v4-pro');
  assert.ok(fuzzy.id.toLowerCase().includes('v4-pro'), `unexpected fuzzy match ${fuzzy.id}`);
});

test('findPrice: unknown model falls back to the default instead of throwing', () => {
  const unknown = findPrice('totally-not-a-real-model-xyz');
  assert.ok(unknown, 'unknown model must still return a price row');
  assert.equal(unknown.id, DEFAULT_MODEL);
  assert.equal(findPrice(undefined).id, DEFAULT_MODEL);
});

test('findPrice: every returned row has usable numeric prices', () => {
  for (const model of loadPrices()) {
    assert.equal(typeof model.input, 'number', `${model.id} input`);
    assert.equal(typeof model.output, 'number', `${model.id} output`);
    assert.ok(Number.isFinite(model.input) && model.input >= 0);
    assert.ok(Number.isFinite(model.output) && model.output >= 0);
  }
  assert.ok(loadPrices().length >= 100, 'price catalogue should stay populated');
});

test('suggestModels: prefix search is case-insensitive and bounded', () => {
  const hits = suggestModels('deepseek', 3);
  assert.ok(hits.length > 0);
  assert.ok(hits.length <= 3);
  for (const id of hits) assert.ok(id.toLowerCase().includes('deepseek'));
  assert.equal(suggestModels('deepseek', 3).length, suggestModels('DEEPSEEK', 3).length);
});

// ---------------------------------------------------------------------------
// estimateCost
// ---------------------------------------------------------------------------

test('estimateCost: implements wastedTokens × calls × 30 × price / 1e6', () => {
  const model = 'DeepSeek-V4-Pro';
  const price = findPrice(model);
  const callsPerDay = 100;
  const wastedTokensPerCall = 1000;

  const cost = estimateCost({ model, callsPerDay, wastedTokensPerCall });

  const perCall = (wastedTokensPerCall / 1_000_000) * price.input;
  assert.equal(cost.currency, 'CNY');
  assert.equal(cost.model, price.id);
  assert.equal(cost.inputPricePerMTok, price.input);
  assert.equal(cost.callsPerDay, callsPerDay);
  assert.equal(cost.wastedTokensPerCall, wastedTokensPerCall);
  assert.equal(cost.wastedPerCall, Number(perCall.toFixed(6)));
  assert.equal(cost.wastedPerDay, Number((perCall * callsPerDay).toFixed(4)));
  assert.equal(cost.wastedPerMonth, Number((perCall * callsPerDay * 30).toFixed(2)));
});

test('estimateCost: monthly = daily × 30 and daily = perCall × calls', () => {
  const cost = estimateCost({ model: 'DeepSeek-V4-Flash', callsPerDay: 4000, wastedTokensPerCall: 515 });
  assert.equal(cost.wastedPerMonth, Number((cost.wastedPerDay * 30).toFixed(2)));
  assert.ok(Math.abs(cost.wastedPerDay - cost.wastedPerCall * cost.callsPerDay) <= 0.01);
  assert.ok(cost.wastedPerMonth > 0);
});

test('estimateCost: zero waste is free and does not go negative', () => {
  const cost = estimateCost({ model: 'DeepSeek-V4-Pro', callsPerDay: 100, wastedTokensPerCall: 0 });
  assert.equal(cost.wastedPerCall, 0);
  assert.equal(cost.wastedPerDay, 0);
  assert.equal(cost.wastedPerMonth, 0);
});

test('estimateCost: scales linearly with wasted tokens', () => {
  const small = estimateCost({ model: 'DeepSeek-V4-Pro', callsPerDay: 10, wastedTokensPerCall: 1_000 });
  const big = estimateCost({ model: 'DeepSeek-V4-Pro', callsPerDay: 10, wastedTokensPerCall: 10_000 });
  assert.equal(big.wastedPerMonth, Number((small.wastedPerMonth * 10).toFixed(2)));
});

test('estimateCost: unknown model silently uses the default row', () => {
  const cost = estimateCost({ model: 'no-such-model-zzz', callsPerDay: 1, wastedTokensPerCall: 1_000_000 });
  assert.equal(cost.model, DEFAULT_MODEL);
  assert.equal(cost.inputPricePerMTok, findPrice(undefined).input);
});

// ---------------------------------------------------------------------------
// formatCny — tiers
// ---------------------------------------------------------------------------

test('formatCny: thousands are abbreviated with k', () => {
  assert.equal(formatCny(1000), '¥1.0k');
  assert.equal(formatCny(1500), '¥1.5k');
  assert.equal(formatCny(12345), '¥12.3k');
});

test('formatCny: 1..1000 uses two decimals', () => {
  assert.equal(formatCny(1), '¥1.00');
  assert.equal(formatCny(61.8), '¥61.80');
  assert.equal(formatCny(999.994), '¥999.99');
});

test('formatCny: 0.01..1 uses three decimals', () => {
  assert.equal(formatCny(0.01), '¥0.010');
  assert.equal(formatCny(0.999), '¥0.999');
});

test('formatCny: below 0.01 uses four decimals, zero is not negative', () => {
  assert.equal(formatCny(0.005), '¥0.0050');
  assert.equal(formatCny(0), '¥0.0000');
  assert.ok(!formatCny(0).includes('-'));
});

test('formatCny: every tier produces a single-line CNY string', () => {
  for (const value of [0, 0.001, 0.02, 0.5, 1, 9.999, 999, 1000, 999_999]) {
    const text = formatCny(value);
    assert.match(text, /^¥\d+(\.\d+)?k?$/, `unexpected format for ${value}: ${text}`);
    assert.ok(!text.includes('\n'));
  }
});
