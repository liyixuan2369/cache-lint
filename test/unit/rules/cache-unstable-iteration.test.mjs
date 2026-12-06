import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/unstable-iteration';
const code = (text, file = 'prompt-builder.ts') => subject('file', text, { id: file, file });

test('Object.entries building a prompt is reported', () => {
  const findings = runRule(RULE, [
    code(
      [
        'const parts = [];',
        'for (const [key, tool] of Object.entries(tools)) {',
        '  parts.push(JSON.stringify(tool));',
        '}',
        "const prompt = parts.join('\\n');",
      ].join('\n'),
    ),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'warn');
  assert.equal(findings[0].impactTokens, 0);
});

test('for...in building a prompt is reported', () => {
  const findings = runRule(RULE, [
    code(["let prompt = '';", 'for (const key in sections) {', '  prompt += sections[key];', '}'].join('\n')),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /for\.\.\.in/);
});

test('spreading a Set into the prompt is reported', () => {
  const findings = runRule(RULE, [
    code("const prompt = [...new Set(tools.map((tool) => tool.name))].join(',');"),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /spread of an unordered collection/);
});

test('Map iteration next to new Map is reported', () => {
  const findings = runRule(RULE, [
    code(
      [
        'const toolByName = new Map(tools.map((tool) => [tool.name, tool]));',
        'let prompt = "";',
        'toolByName.forEach((tool) => { prompt += tool.description; });',
      ].join('\n'),
    ),
  ]);
  assert.equal(findings.length, 1);
});

test('iteration without a prompt/system/tools keyword in the window is ignored', () => {
  const findings = runRule(RULE, [code('const values = Object.values(config);\nconsole.log(values);')]);
  assert.equal(findings.length, 0);
});

test('markdown prompt files are not treated as code', () => {
  const findings = runRule(RULE, [
    subject('file', 'Use Object.keys(prompt) carefully.', { id: 'docs/prompt.md', file: 'docs/prompt.md' }),
  ]);
  assert.equal(findings.length, 0);
});

test('forEach without a Map/Set in the window is ignored', () => {
  const findings = runRule(RULE, [code('const prompt = names.forEach((name) => { total += name.length; });')]);
  assert.equal(findings.length, 0);
});

test('tool-list builds from Object.keys stay with cache/tool-order', () => {
  const findings = runRule(RULE, [code('const toolDefs = Object.keys(tools).map((name) => ({ name }));')]);
  assert.equal(findings.length, 0);
});
