#!/usr/bin/env node
/**
 * Aggregate benchmark: run cache-lint's static analysis over a corpus of real system prompts.
 *
 *   node scripts/bench-corpus.mjs <dir> [--limit N] [--json out.json] [--quiet]
 *
 * Output is aggregate only (counts, rates, token medians) plus file paths — never prompt text.
 * This is how the launch article's numbers were produced, so anyone can reproduce them.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { lint } from '../dist/index.js';

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--'));
const limitFlag = args.indexOf('--limit');
const limit = limitFlag >= 0 ? Number(args[limitFlag + 1]) : Infinity;
const jsonFlag = args.indexOf('--json');
const outPath = jsonFlag >= 0 ? args[jsonFlag + 1] : undefined;
const quiet = args.includes('--quiet');
const noPaths = args.includes('--no-paths');

if (!root) {
  console.error('usage: node scripts/bench-corpus.mjs <dir> [--limit N] [--json out.json]');
  process.exit(2);
}

const files = [];
walk(resolve(root));
if (!quiet) console.error(`corpus: ${files.length} files under ${root}`);

const PROMPT_SIG = /(^|\n)\s*(You are|You're|Your (role|task|job)|## ?Role|<role>|<instructions>|你是|你是一个|你是一名)/i;
const DOC_NAME = /(readme|changelog|license|contributing|index)\.(md|txt)$/i;
function looksLikePrompt(file, text) {
  if (DOC_NAME.test(file)) return false;
  if (text.length < 500) return false;
  return PROMPT_SIG.test(text.slice(0, 4000));
}

const byRule = new Map();
const severities = { error: 0, warn: 0, info: 0 };
let withFindings = 0;
let promptFiles = 0;
let docFiles = 0;
let promptWithFindings = 0;
let promptWithCacheBreaking = 0;
let promptTokens = 0;
let promptUnstableTokens = 0;
let promptWithErrors = 0;
let withErrors = 0;
let totalTokens = 0;
const tokenSamples = [];
const worst = [];

for (const file of files.slice(0, limit)) {
  let text;
  try {
    text = statSync(file).isFile() ? readFileSync(file, 'utf8') : undefined;
  } catch {
    text = undefined;
  }
  if (!text || text.trim().length === 0) continue;
  const isPrompt = looksLikePrompt(file, text);
  if (isPrompt) promptFiles++;
  else docFiles++;
  const result = lint(
    { target: file, subjects: [{ id: relative(root, file), kind: isPrompt ? 'system' : 'file', text }] },
    { callsPerDay: 1000, locale: 'en' },
  );
  if (isPrompt) {
    if (result.findings.length > 0) promptWithFindings++;
    if (result.summary.errors > 0) promptWithErrors++;
    const cacheBreaking = result.findings.filter(
      (f) => f.ruleId.startsWith('cache/') && f.severity !== 'info' && (f.impactTokens ?? 0) > 0,
    );
    if (cacheBreaking.length > 0) promptWithCacheBreaking++;
    promptTokens += resultPrefixTokens(text);
    promptUnstableTokens += Math.max(0, ...cacheBreaking.map((f) => f.impactTokens ?? 0));
  }
  if (result.findings.length > 0) withFindings++;
  if (result.summary.errors > 0) withErrors++;
  tokenSamples.push(resultPrefixTokens(text));
  for (const f of result.findings) {
    byRule.set(f.ruleId, (byRule.get(f.ruleId) ?? 0) + 1);
    severities[f.severity]++;
  }
  worst.push({ file: relative(root, file), score: result.score, findings: result.findings.length });
}

function resultPrefixTokens(text) {
  // mirrors the engine's estimate so the article can report "median prefix size"
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if ((c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff)) cjk++;
  }
  return Math.ceil(cjk + (text.length - cjk) / 4);
}

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries.sort()) {
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(full);
    else if (st.isFile() && ['.md', '.txt', '.prompt'].includes(extname(full).toLowerCase())) files.push(full);
  }
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const n = tokenSamples.length;
const report = {
  corpus: resolve(root),
  files: n,
  classified: { prompt: promptFiles, doc: docFiles },
  promptOnly: {
    files: promptFiles,
    withFindings: promptWithFindings,
    withErrors: promptWithErrors,
    pctWithFindings: promptFiles ? +(100 * promptWithFindings / promptFiles).toFixed(1) : 0,
    pctWithErrors: promptFiles ? +(100 * promptWithErrors / promptFiles).toFixed(1) : 0,
    cacheBreaking: promptWithCacheBreaking,
    pctCacheBreaking: promptFiles ? +(100 * promptWithCacheBreaking / promptFiles).toFixed(1) : 0,
    unstableTokenShare: promptTokens ? +(100 * promptUnstableTokens / promptTokens).toFixed(1) : 0,
  },
  filesWithFindings: withFindings,
  filesWithErrors: withErrors,
  pctWithFindings: n ? +(100 * withFindings / n).toFixed(1) : 0,
  pctWithErrors: n ? +(100 * withErrors / n).toFixed(1) : 0,
  medianPrefixTokens: median(tokenSamples),
  findingsByRule: Object.fromEntries([...byRule.entries()].sort((a, b) => b[1] - a[1])),
  findingsBySeverity: severities,
  worstScores: noPaths
    ? worst.sort((a, b) => a.score - b.score).slice(0, 10).map((w) => ({ score: w.score, findings: w.findings }))
    : worst.sort((a, b) => a.score - b.score).slice(0, 10),
};

if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
if (!quiet) {
  console.log(`files                 ${report.files}`);
  console.log(`with findings         ${report.filesWithFindings} (${report.pctWithFindings}%)`);
  console.log(`with errors           ${report.filesWithErrors} (${report.pctWithErrors}%)`);
  console.log(`classified            ${report.classified.prompt} prompts / ${report.classified.doc} docs`);
  console.log(`prompt-only hit rate  ${report.promptOnly.pctWithFindings}% with findings, ${report.promptOnly.pctWithErrors}% with errors (n=${report.promptOnly.files})`);
  console.log(`cache-breaking        ${report.promptOnly.cacheBreaking} (${report.promptOnly.pctCacheBreaking}%), token share ${report.promptOnly.unstableTokenShare}%`);
  console.log(`median prefix tokens  ${report.medianPrefixTokens}`);
  console.log('findings by rule');
  for (const [rule, count] of Object.entries(report.findingsByRule)) {
    console.log(`  ${String(count).padStart(4)}  ${rule}`);
  }
}
