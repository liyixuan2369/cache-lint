/**
 * Unit tests for the core math: token estimation, prefix analysis, line/column maths and scoring.
 *
 * Conventions (SPEC.md): node:test + .mjs, importing the *built* artifacts from dist/.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  estimateTokens,
  commonPrefixLength,
  lineColAt,
  analyzePrefix,
  computeScore,
  gradeOf,
} from '../../dist/index.js';

// ---------------------------------------------------------------------------
// estimateTokens
// ---------------------------------------------------------------------------

test('estimateTokens: empty and whitespace-only input is free', () => {
  assert.equal(estimateTokens(''), 0);
  // 3 spaces -> ceil(3 / 4) = 1
  assert.equal(estimateTokens('   '), 1);
});

test('estimateTokens: pure ASCII uses ~4 chars per token', () => {
  assert.equal(estimateTokens('a'), 1);
  assert.equal(estimateTokens('abc'), 1);
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('abcde'), 2);
  assert.equal(estimateTokens('a'.repeat(400)), 100);
  // monotonic in length
  let previous = 0;
  for (let n = 1; n <= 64; n++) {
    const value = estimateTokens('x'.repeat(n));
    assert.ok(value >= previous, 'token count must be monotonic');
    previous = value;
  }
});

test('estimateTokens: CJK costs about one token per character', () => {
  assert.equal(estimateTokens('你'), 1);
  assert.equal(estimateTokens('你好世界'), 4);
  assert.equal(estimateTokens('你'.repeat(100)), 100);
  // fullwidth forms (U+FF00–U+FFEF) are counted as CJK
  assert.equal(estimateTokens('ＡＢ'), 2);
  // hangul (U+AC00–U+D7AF)
  assert.equal(estimateTokens('한국'), 2);
});

test('estimateTokens: mixed CJK + ASCII sums both halves', () => {
  // 2 CJK + 3 ASCII -> ceil(2 + 3/4) = 3
  assert.equal(estimateTokens('abc中文'), 3);
  // 2 CJK + 2 ASCII -> ceil(2 + 2/4) = 3
  assert.equal(estimateTokens('中文ab'), 3);
  // 2 CJK + 8 ASCII -> ceil(2 + 2) = 4
  assert.equal(estimateTokens('中文abcdefgh'), 4);
  assert.ok(estimateTokens('中文abcdefgh') > estimateTokens('abcdefgh'));
});

// ---------------------------------------------------------------------------
// commonPrefixLength
// ---------------------------------------------------------------------------

test('commonPrefixLength: identical strings share their whole length', () => {
  assert.equal(commonPrefixLength('hello world', 'hello world'), 11);
  assert.equal(commonPrefixLength('', ''), 0);
});

test('commonPrefixLength: unrelated strings share nothing', () => {
  assert.equal(commonPrefixLength('aaaa', 'bbbb'), 0);
  assert.equal(commonPrefixLength('x', 'y'), 0);
});

test('commonPrefixLength: partial overlap and prefix-of relationship', () => {
  assert.equal(commonPrefixLength('abcdef', 'abcxyz'), 3);
  assert.equal(commonPrefixLength('abc', 'abcdef'), 3);
  assert.equal(commonPrefixLength('', 'abc'), 0);
  // newlines count like any other code unit
  assert.equal(commonPrefixLength('a\nb', 'a\nc'), 2);
});

// ---------------------------------------------------------------------------
// lineColAt
// ---------------------------------------------------------------------------

test('lineColAt: 1-based line and column', () => {
  const text = 'a\nbc\nd';
  assert.deepEqual(lineColAt(text, 0), { line: 1, column: 1 });
  assert.deepEqual(lineColAt(text, 1), { line: 1, column: 2 });
  assert.deepEqual(lineColAt(text, 2), { line: 2, column: 1 });
  assert.deepEqual(lineColAt(text, 4), { line: 2, column: 3 });
  assert.deepEqual(lineColAt(text, 5), { line: 3, column: 1 });
});

test('lineColAt: clamps indexes past the end and accepts a fresh string', () => {
  assert.deepEqual(lineColAt('a\nbc', 99), { line: 2, column: 3 });
  assert.deepEqual(lineColAt('', 0), { line: 1, column: 1 });
  assert.deepEqual(lineColAt('', 10), { line: 1, column: 1 });
});

// ---------------------------------------------------------------------------
// analyzePrefix
// ---------------------------------------------------------------------------

test('analyzePrefix: identical prefixes are 100% stable', () => {
  const text = 'You are a helpful assistant.\nAlways answer in Chinese.\n';
  const analysis = analyzePrefix(text, text);
  assert.equal(analysis.stability, 1);
  assert.equal(analysis.unstableTokens, 0);
  assert.equal(analysis.commonPrefixChars, text.length);
  assert.equal(analysis.divergeAt, text.length);
  assert.ok(analysis.stableTokens > 0);
  assert.equal(analysis.stableTokens, analysis.totalTokens);
});

test('analyzePrefix: completely unrelated prefixes are 0% stable', () => {
  const analysis = analyzePrefix('aaaa', 'bbbb');
  assert.equal(analysis.stability, 0);
  assert.equal(analysis.commonPrefixChars, 0);
  assert.equal(analysis.divergeAt, 0);
  assert.ok(analysis.unstableTokens > 0);
  assert.equal(analysis.stableTokens, 0);
});

test('analyzePrefix: only the tail differs -> high stability', () => {
  const head = 'system prompt line.\n'.repeat(20); // 400 ascii chars, fully shared
  const a = head + 'A'.repeat(50);
  const b = head + 'B'.repeat(50);
  const analysis = analyzePrefix(a, b);

  assert.equal(analysis.commonPrefixChars, head.length);
  assert.equal(analysis.divergeAt, head.length);
  assert.ok(analysis.stability > 0.8, `expected >0.8, got ${analysis.stability}`);
  assert.ok(analysis.stableTokens > analysis.unstableTokens);
  assert.equal(analysis.unstableTokens, analysis.totalTokens - analysis.stableTokens);
});

test('analyzePrefix: report where the prefixes diverge', () => {
  const a = 'line one\nline two\nline three\n';
  const b = 'line one\nline two\nline FOUR\n';
  const analysis = analyzePrefix(a, b);
  assert.equal(analysis.divergeLine, 3);
  assert.equal(analysis.divergeText, 'line three');
  assert.equal(analysis.minLength, Math.min(a.length, b.length));
});

test('analyzePrefix: empty prefixes are trivially stable, never NaN', () => {
  const analysis = analyzePrefix('', '');
  assert.equal(analysis.totalTokens, 0);
  assert.equal(analysis.stableTokens, 0);
  assert.equal(analysis.stability, 1);
  assert.equal(analysis.unstableTokens, 0);
  assert.ok(Number.isFinite(analysis.stability));
});

// ---------------------------------------------------------------------------
// computeScore / gradeOf
// ---------------------------------------------------------------------------

test('computeScore: no findings is a perfect score', () => {
  assert.equal(computeScore([]), 100);
});

test('computeScore: penalties are applied once per rule, at its worst severity', () => {
  const oneError = computeScore([{ ruleId: 'cache/no-timestamp', severity: 'error' }]);
  const threeErrorsSameRule = computeScore([
    { ruleId: 'cache/no-timestamp', severity: 'error' },
    { ruleId: 'cache/no-timestamp', severity: 'error' },
    { ruleId: 'cache/no-timestamp', severity: 'error' },
  ]);
  assert.equal(oneError, threeErrorsSameRule);

  // error + warn + info from the same rule still counts as a single error penalty
  const mixedSameRule = computeScore([
    { ruleId: 'cache/x', severity: 'error' },
    { ruleId: 'cache/x', severity: 'warn' },
    { ruleId: 'cache/x', severity: 'info' },
  ]);
  assert.equal(mixedSameRule, oneError);
});

test('computeScore: distinct rules stack penalties', () => {
  const error = 100 - computeScore([{ ruleId: 'a', severity: 'error' }]);
  const warn = 100 - computeScore([{ ruleId: 'a', severity: 'warn' }]);
  const info = 100 - computeScore([{ ruleId: 'a', severity: 'info' }]);

  assert.ok(error > warn && warn > info, 'severity weights must be error > warn > info');
  assert.equal(
    computeScore([
      { ruleId: 'a', severity: 'error' },
      { ruleId: 'b', severity: 'warn' },
      { ruleId: 'c', severity: 'info' },
    ]),
    100 - (error + warn + info),
  );
});

test('computeScore: clamps to 0..100', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ruleId: `rule/${i}`, severity: 'error' }));
  assert.equal(computeScore(many), 0);
  assert.equal(computeScore([{ ruleId: 'a', severity: 'info' }]) > 0, true);
});

test('gradeOf: boundaries 90 / 75 / 60 / 40', () => {
  assert.equal(gradeOf(100), 'A');
  assert.equal(gradeOf(90), 'A');
  assert.equal(gradeOf(89), 'B');
  assert.equal(gradeOf(75), 'B');
  assert.equal(gradeOf(74), 'C');
  assert.equal(gradeOf(60), 'C');
  assert.equal(gradeOf(59), 'D');
  assert.equal(gradeOf(40), 'D');
  assert.equal(gradeOf(39), 'F');
  assert.equal(gradeOf(0), 'F');
});

test('gradeOf: every score in 0..100 yields a known grade', () => {
  const seen = new Set();
  for (let score = 0; score <= 100; score++) {
    const grade = gradeOf(score);
    assert.ok(['A', 'B', 'C', 'D', 'F'].includes(grade), `unexpected grade ${grade}`);
    seen.add(grade);
  }
  assert.equal(seen.size, 5);
});
