/**
 * Unit tests for the renderers: JSON, Markdown, SVG badge and terminal output.
 *
 * Every renderer takes a `LintResult`, so these tests build one by hand: that keeps the
 * expectations independent of which rules happen to be registered on any given day.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderJson,
  renderMarkdown,
  renderBadge,
  renderTerminal,
  formatCny,
} from '../../dist/index.js';

/** A realistic result with findings + cost + prefix analysis, i.e. every optional branch taken. */
function makeResult(overrides = {}) {
  const findings = [
    {
      ruleId: 'cache/no-timestamp',
      title: 'Timestamp injected into the cacheable prefix',
      severity: 'error',
      message: 'ISO datetime literal found in the prefix.',
      detail: 'It changes on every call.',
      subjectId: 'system',
      line: 3,
      column: 6,
      snippet: '当前时间：2026-12-06 01:52:33',
      suggestion: 'Move the clock into a user message.',
      impactTokens: 480,
    },
    {
      ruleId: 'cache/tool-order',
      title: 'Tool definitions may reorder between calls',
      severity: 'warn',
      message: 'Tool definitions are not in a stable order | unsorted.',
      file: 'agent.json',
      line: 12,
      suggestion: 'Sort tools before serialising.',
      impactTokens: 20,
    },
  ];
  const result = {
    tool: { name: 'cache-lint', version: '0.1.0' },
    target: '/tmp/fixture/agent.json',
    model: 'DeepSeek-V4-Flash',
    callsPerDay: 4000,
    score: 75,
    grade: 'B',
    findings,
    summary: {
      errors: 1,
      warnings: 1,
      infos: 0,
      rulesTriggered: 2,
      totalFindings: 2,
    },
    prefix: {
      commonPrefixChars: 210,
      minLength: 700,
      divergeAt: 210,
      divergeLine: 3,
      divergeText: '当前时间：2026-12-06 01:52:33',
      stableTokens: 200,
      totalTokens: 480,
      stability: 0.42,
      unstableTokens: 280,
    },
    cost: {
      currency: 'CNY',
      model: 'DeepSeek-V4-Flash',
      inputPricePerMTok: 1,
      callsPerDay: 4000,
      wastedTokensPerCall: 515,
      wastedPerCall: 0.000515,
      wastedPerDay: 2.06,
      wastedPerMonth: 61.8,
    },
    generatedAt: '2026-12-06T00:00:00.000Z',
  };
  return { ...result, ...overrides };
}

// ---------------------------------------------------------------------------
// renderJson
// ---------------------------------------------------------------------------

test('renderJson: output is parseable JSON with every contract field', () => {
  const result = makeResult();
  const parsed = JSON.parse(renderJson(result));

  assert.equal(parsed.tool.name, 'cache-lint');
  assert.equal(typeof parsed.tool.version, 'string');
  assert.equal(parsed.target, result.target);
  assert.equal(parsed.model, result.model);
  assert.equal(parsed.callsPerDay, 4000);
  assert.equal(parsed.score, 75);
  assert.equal(parsed.grade, 'B');
  assert.ok(Array.isArray(parsed.findings));
  assert.equal(parsed.findings.length, 2);
  assert.equal(parsed.findings[0].ruleId, 'cache/no-timestamp');
  assert.equal(parsed.findings[0].severity, 'error');
  assert.equal(parsed.findings[0].impactTokens, 480);

  for (const key of ['errors', 'warnings', 'infos', 'rulesTriggered', 'totalFindings']) {
    assert.equal(typeof parsed.summary[key], 'number', `summary.${key} must be numeric`);
  }
  assert.equal(parsed.summary.errors, 1);
  assert.equal(parsed.summary.totalFindings, 2);

  assert.equal(parsed.cost.wastedPerMonth, 61.8);
  assert.equal(parsed.prefix.stability, 0.42);
  assert.equal(parsed.generatedAt, result.generatedAt);
});

test('renderJson: pretty and compact modes both round-trip', () => {
  const result = makeResult();
  const pretty = renderJson(result);
  const compact = renderJson(result, false);

  assert.deepEqual(JSON.parse(pretty), JSON.parse(compact));
  assert.ok(pretty.includes('\n  '), 'pretty output is indented');
  assert.ok(!compact.includes('\n'), 'compact output is one line');
});

test('renderJson: a clean result parses with an empty findings array', () => {
  const clean = makeResult({
    score: 100,
    grade: 'A',
    findings: [],
    summary: { errors: 0, warnings: 0, infos: 0, rulesTriggered: 0, totalFindings: 0 },
    cost: undefined,
    prefix: undefined,
  });
  const parsed = JSON.parse(renderJson(clean));
  assert.deepEqual(parsed.findings, []);
  assert.equal(parsed.score, 100);
  assert.equal(parsed.grade, 'A');
});

// ---------------------------------------------------------------------------
// renderMarkdown
// ---------------------------------------------------------------------------

test('renderMarkdown: starts with the report heading and carries score + grade', () => {
  const markdown = renderMarkdown(makeResult());
  assert.ok(markdown.startsWith('## cache-lint report'));
  assert.ok(markdown.includes('75/100'), 'score is rendered');
  assert.ok(markdown.includes('B'), 'grade is rendered');
  assert.ok(markdown.includes('1 errors'));
  assert.ok(markdown.includes('1 warnings'));
});

test('renderMarkdown: renders a GitHub table with one row per finding', () => {
  const markdown = renderMarkdown(makeResult());
  assert.ok(markdown.includes('| # | severity | rule | finding | where | tokens at risk |'));
  assert.ok(markdown.includes('|---|'));

  const rows = markdown
    .split('\n')
    .filter((line) => line.startsWith('| ') && !line.startsWith('| #') && !line.startsWith('|---'));
  assert.equal(rows.length, 2, 'one table row per finding');
  assert.ok(rows[0].includes('`cache/no-timestamp`'));
  assert.ok(rows[0].includes('system:3'));
  assert.ok(rows[0].includes('480'));
  assert.ok(rows[1].includes('`cache/tool-order`'));
  assert.ok(rows[1].includes('agent.json:12'));
});

test('renderMarkdown: escapes pipes inside finding text', () => {
  const markdown = renderMarkdown(makeResult());
  assert.ok(markdown.includes('stable order \\| unsorted'), 'pipes must be escaped for tables');
});

test('renderMarkdown: shows the monthly amount and the model', () => {
  const markdown = renderMarkdown(makeResult());
  const money = formatCny(61.8); // ¥61.80
  assert.ok(markdown.includes(money), `expected ${money} in markdown`);
  assert.ok(markdown.includes('/month'));
  assert.ok(markdown.includes('515 tokens re-billed per call'));
  assert.ok(markdown.includes('DeepSeek-V4-Flash'));
});

test('renderMarkdown: shows prefix stability when --diff was used', () => {
  const markdown = renderMarkdown(makeResult());
  assert.ok(markdown.includes('Prefix stability'));
  assert.ok(markdown.includes('42%'));
  assert.ok(markdown.includes('diverge'));
});

test('renderMarkdown: suggestions land in the "How to fix" section', () => {
  const markdown = renderMarkdown(makeResult());
  assert.ok(markdown.includes('<details><summary>How to fix</summary>'));
  assert.ok(markdown.includes('Move the clock into a user message.'));
  assert.ok(markdown.includes('Sort tools before serialising.'));
});

test('renderMarkdown: a clean result says so instead of printing an empty table', () => {
  const markdown = renderMarkdown(
    makeResult({
      score: 100,
      grade: 'A',
      findings: [],
      summary: { errors: 0, warnings: 0, infos: 0, rulesTriggered: 0, totalFindings: 0 },
      cost: undefined,
      prefix: undefined,
    }),
  );
  assert.ok(markdown.includes('No problems found'));
  assert.ok(!markdown.includes('tokens at risk'));
});

// ---------------------------------------------------------------------------
// renderBadge
// ---------------------------------------------------------------------------

const GRADE_COLOR_HINTS = {
  A: '2ea44f',
  B: '3fb950',
  C: 'd29922',
  D: 'f0883e',
  F: 'cf222e',
};

test('renderBadge: emits a well-formed standalone SVG', () => {
  const svg = renderBadge(makeResult());
  assert.ok(svg.startsWith('<svg'), 'badge starts with the svg element');
  assert.ok(svg.trimEnd().endsWith('</svg>'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.match(svg, /width="\d+"/);
  assert.match(svg, /height="\d+"/);
  assert.ok(svg.includes('role="img"'));
  assert.ok(!svg.includes('undefined'), 'no undefined leaked into the SVG');
  assert.ok(svg.includes('fill="#'), 'the badge carries a fill colour');
});

test('renderBadge: shows score and grade in the accessible label', () => {
  const svg = renderBadge(makeResult());
  assert.ok(svg.includes('aria-label="cache-lint: 75 B"'));
  assert.ok(svg.includes('<title>cache-lint: 75 B</title>'));
});

test('renderBadge: every grade gets a distinct colour matching its severity', () => {
  const colours = new Map();
  for (const grade of ['A', 'B', 'C', 'D', 'F']) {
    const svg = renderBadge(makeResult({ grade }));
    const match = svg.match(/fill="(#[0-9a-f]{6})"/i);
    assert.ok(match, `grade ${grade} must set a fill colour`);
    colours.set(grade, match[1].toLowerCase());
    assert.ok(
      svg.includes(GRADE_COLOR_HINTS[grade]),
      `grade ${grade} should use its known colour`,
    );
  }
  assert.equal(new Set(colours.values()).size, 5, 'all five grades must look different');
});

test('renderBadge: label and style options are honoured', () => {
  const svg = renderBadge(makeResult({ grade: 'A', score: 99 }), { label: 'prefix', style: 'flat-square' });
  assert.ok(svg.includes('prefix: 99 A'));
  assert.ok(svg.includes('rx="0"'), 'flat-square badges have square corners');
});

// ---------------------------------------------------------------------------
// renderTerminal
// ---------------------------------------------------------------------------

test('renderTerminal: --no-color output contains no ANSI escapes', () => {
  const plain = renderTerminal(makeResult(), { color: false, locale: 'zh' });
  assert.ok(!plain.includes('\u001b'), 'colour codes must be absent when color:false');
});

test('renderTerminal: colour output does use ANSI escapes', () => {
  const colour = renderTerminal(makeResult(), { color: true, locale: 'zh' });
  assert.ok(colour.includes('\u001b['));
});

test('renderTerminal: zh locale renders score, findings and the cost estimate', () => {
  const text = renderTerminal(makeResult(), { color: false, locale: 'zh' });
  assert.ok(text.includes('评分'));
  assert.ok(text.includes('75'));
  assert.ok(text.includes('B'));
  assert.ok(text.includes('cache/no-timestamp'), 'rule id is shown');
  assert.ok(text.includes('Timestamp injected into the cacheable prefix'), 'finding title is shown');
  assert.ok(text.includes('480'), 'impact tokens are shown');
  assert.ok(text.includes('预估浪费'));
  assert.ok(text.includes('¥61.80'));
  assert.ok(text.includes('前缀稳定性'));
  assert.ok(text.includes('42%'));
});

test('renderTerminal: en locale is fully translated', () => {
  const text = renderTerminal(makeResult(), { color: false, locale: 'en' });
  assert.ok(text.includes('score'));
  assert.ok(text.includes('Estimated waste'));
  assert.ok(text.includes('Prefix stability'));
  assert.ok(text.includes('/ per month'));
});

test('renderTerminal: a clean result announces success in both locales', () => {
  const clean = makeResult({
    score: 100,
    grade: 'A',
    findings: [],
    summary: { errors: 0, warnings: 0, infos: 0, rulesTriggered: 0, totalFindings: 0 },
    cost: undefined,
    prefix: undefined,
  });
  assert.ok(renderTerminal(clean, { color: false, locale: 'zh' }).includes('没有发现问题'));
  assert.ok(renderTerminal(clean, { color: false, locale: 'en' }).includes('No problems found'));
});

test('renderTerminal: progress bar always spans 20 cells', () => {
  for (const score of [0, 50, 100]) {
    const text = renderTerminal(makeResult({ score, grade: score >= 90 ? 'A' : 'C' }), {
      color: false,
      locale: 'en',
    });
    const bar = text.split('\n').find((line) => line.includes('█') || line.includes('░'));
    assert.ok(bar, `progress bar missing for score ${score}`);
    assert.equal((bar.match(/[█░]/g) ?? []).length, 20);
  }
});
