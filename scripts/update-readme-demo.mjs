#!/usr/bin/env node
/**
 * Keep the README demo blocks honest: run the real CLI and inject its output.
 *
 *   node scripts/update-readme-demo.mjs [--check]
 *
 * Blocks are delimited by:
 *   <!-- auto:<key>:start -->  ...  <!-- auto:<key>:end -->
 * Legacy placeholders (`<!--DEMO_OUTPUT-->` etc.) are upgraded to markers on first run.
 * `--check` exits 1 when a block is stale (useful in CI).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

const BLOCKS = [
  { key: 'unstable', args: ['examples/unstable-agent/agent.json'], legacy: '<!--DEMO_OUTPUT-->' },
  { key: 'stable', args: ['examples/stable-agent/agent.json'], legacy: '<!--STABLE_OUTPUT-->' },
  {
    key: 'diff',
    args: ['--diff', 'examples/diff/before.json', 'examples/diff/after.json'],
    legacy: '<!--DIFF_OUTPUT-->',
  },
];

const files = ['README.md', 'README.zh-CN.md'];
let stale = false;

for (const file of files) {
  const path = resolve(root, file);
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    continue;
  }
  let next = text;
  for (const block of BLOCKS) {
    const output = run(block.args);
    const fenced = '```\n' + output + '\n```';
    const start = `<!-- auto:${block.key}:start -->`;
    const end = `<!-- auto:${block.key}:end -->`;
    const marked = new RegExp(`${escape(start)}[\\s\\S]*?${escape(end)}`);

    if (marked.test(next)) {
      next = next.replace(marked, `${start}\n${fenced}\n${end}`);
    } else if (block.legacy && next.includes(block.legacy)) {
      next = next.replace(block.legacy, `${start}\n${fenced}\n${end}`);
    } else if (next.includes(start) && next.includes(end)) {
      const startIndex = next.indexOf(start) + start.length;
      const endIndex = next.indexOf(end);
      next = next.slice(0, startIndex) + `\n${fenced}\n` + next.slice(endIndex);
    } else {
      console.warn(`warn: ${file} has no block for "${block.key}"`);
    }
  }
  if (next !== text) {
    stale = true;
    if (!check) {
      writeFileSync(path, next);
      console.log(`updated ${file}`);
    } else {
      console.error(`stale: ${file}`);
    }
  }
}

if (check && stale) process.exit(1);
if (!stale) console.log('demo blocks are up to date');

function run(args) {
  const result = spawnSync(process.execPath, [resolve(root, 'dist/cli.js'), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`cli failed for ${args.join(' ')}: ${result.stderr}`);
  }
  return stripAnsi(result.stdout).trimEnd();
}

function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
