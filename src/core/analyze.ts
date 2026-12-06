import type {
  Finding,
  Grade,
  Subject,
  LintInput,
  LintOptions,
  LintResult,
  ResolvedOptions,
  Rule,
  RuleContext,
  RuleReport,
  Severity,
} from './types.js';
import { estimateTokens } from './tokenize.js';
import { analyzePrefix, lineColAt, snapshotPrefix } from './prefix.js';
import { computeSeriesAnalysis } from './series.js';
import { computeScore, gradeOf } from './score.js';
import { listRules } from './registry.js';
import { estimateCost } from '../cost/estimate.js';
import { DEFAULT_MODEL, findPrice } from '../cost/prices.js';
import '../rules/index.js';

export const VERSION = '0.1.0';
export const TOOL_NAME = 'cache-lint';

const SEVERITY_RANK: Record<Severity, number> = { info: 0, warn: 1, error: 2 };

export function resolveOptions(input: LintInput, options: LintOptions): ResolvedOptions {
  const model = options.model ?? input.snapshot?.model ?? DEFAULT_MODEL;
  return {
    model,
    callsPerDay: options.callsPerDay ?? input.snapshot?.callsPerDay ?? 1000,
    minImpact: options.minImpact ?? 0,
    locale: options.locale ?? 'zh',
    rules: options.rules ?? {},
  };
}

export function lint(input: LintInput, options: LintOptions = {}): LintResult {
  const resolved = resolveOptions(input, options);
  const prefixes = input.diff ? diffPrefixes(input) : undefined;
  const series = input.series && input.series.length >= 2
    ? computeSeriesAnalysis(input.series.map((snap) => snapshotPrefix(snap.system, snap.tools)))
    : undefined;
  const findings = runRules(input, resolved, prefixes, series);
  const filtered = findings.filter((f) => (f.impactTokens ?? 0) >= resolved.minImpact);

  // A mutation inside the system prompt also invalidates every byte that follows it in the
  // cacheable prefix (tools come after system), so findings get boosted by the tail subjects.
  const boosted = filtered.map((f) => ({ ...f, impactTokens: boostImpact(f, input) }));
  const prefixTokens = series
    ? series.maxTokens
    : prefixes?.totalTokens ?? cacheablePrefixTokens(input);
  const seriesWaste = series ? Math.max(0, series.maxTokens - series.commonTokens) : 0;
  const rawWaste = Math.max(seriesWaste, boosted.reduce((max, f) => Math.max(max, f.impactTokens ?? 0), 0));
  const wastedTokensPerCall = Math.min(rawWaste, prefixTokens > 0 ? prefixTokens : rawWaste);

  const price = findPrice(resolved.model);
  const cost = estimateCost({
    model: price.id,
    callsPerDay: resolved.callsPerDay,
    wastedTokensPerCall,
  });

  const score = computeScore(boosted);
  const summary = {
    errors: boosted.filter((f) => f.severity === 'error').length,
    warnings: boosted.filter((f) => f.severity === 'warn').length,
    infos: boosted.filter((f) => f.severity === 'info').length,
    rulesTriggered: new Set(boosted.map((f) => f.ruleId)).size,
    totalFindings: boosted.length,
  };

  const result: LintResult = {
    tool: { name: TOOL_NAME, version: VERSION },
    target: input.target,
    model: price.id,
    callsPerDay: resolved.callsPerDay,
    score,
    // A lint score is a summary, not a verdict: any error-level finding means the prefix is
    // broken today, so it can never grade above C no matter how few rules fired.
    grade: capGrade(gradeOf(score), summary.errors > 0 ? 'C' : 'A'),
    findings: sortFindings(boosted),
    summary,
    generatedAt: new Date().toISOString(),
  };
  if (prefixes) result.prefix = prefixes;
  if (series) result.series = series;
  if (cost.wastedTokensPerCall > 0) result.cost = cost;
  return result;
}

function diffPrefixes(input: LintInput) {
  const a = input.diff?.a;
  const b = input.diff?.b;
  if (!a || !b) return undefined;
  return analyzePrefix(
    snapshotPrefix(a.system, a.tools),
    snapshotPrefix(b.system, b.tools),
  );
}

function runRules(
  input: LintInput,
  options: ResolvedOptions,
  prefix: ReturnType<typeof analyzePrefix> | undefined,
  series: ReturnType<typeof computeSeriesAnalysis> | undefined,
): Finding[] {
  const findings: Finding[] = [];
  const allText = input.subjects.map((s) => s.text).join('\n');
  const helpers = {
    estimateTokens,
    lineColAt,
    allText: () => allText,
    subjectText: (kind: 'system' | 'tools' | 'messages' | 'file') =>
      input.subjects.filter((s) => s.kind === kind).map((s) => s.text).join('\n'),
  };

  for (const rule of listRules()) {
    const override = options.rules[rule.id];
    if (override === 'off') continue;
    const severity: Severity = override ?? rule.defaultSeverity;
    const ctx: RuleContext = {
      input,
      subjects: input.subjects,
      snapshot: input.snapshot,
      options,
      helpers,
      ...(prefix !== undefined ? { prefix } : {}),
      ...(series !== undefined ? { series } : {}),
      report(payload: RuleReport) {
        const merged: Finding = {
          ruleId: rule.id,
          title: payload.title ?? rule.title,
          severity: payload.severity ?? severity,
          message: payload.message,
          ...(payload.detail !== undefined ? { detail: payload.detail } : {}),
          ...(payload.subjectId !== undefined ? { subjectId: payload.subjectId } : {}),
          ...(payload.file !== undefined ? { file: payload.file } : {}),
          ...(payload.line !== undefined ? { line: payload.line } : {}),
          ...(payload.column !== undefined ? { column: payload.column } : {}),
          ...(payload.snippet !== undefined ? { snippet: payload.snippet } : {}),
          ...(payload.suggestion !== undefined ? { suggestion: payload.suggestion } : {}),
          ...(payload.impactTokens !== undefined ? { impactTokens: payload.impactTokens } : {}),
          ...(rule.docs !== undefined ? { docs: rule.docs } : {}),
        };
        findings.push(merged);
      },
    };
    try {
      rule.detect(ctx);
    } catch (error) {
      findings.push({
        ruleId: rule.id,
        title: rule.title,
        severity: 'info',
        message: `rule crashed: ${(error as Error).message}`,
      });
    }
  }
  return findings;
}

/**
 * Subjects in cache order: the system prompt is always first, tool schemas come after it.
 * The caller's array order must not matter — a browser build once pushed tools before
 * system and silently lost the tools' weight from every estimate.
 */
const CACHE_ORDER: Array<Subject['kind']> = ['system', 'tools'];

function orderedCacheSubjects(input: LintInput): Subject[] {
  return input.subjects
    .map((subject, index) => ({ subject, index }))
    .filter(({ subject }) => CACHE_ORDER.includes(subject.kind))
    .sort(
      (a, b) =>
        CACHE_ORDER.indexOf(a.subject.kind) - CACHE_ORDER.indexOf(b.subject.kind) ||
        a.index - b.index,
    )
    .map(({ subject }) => subject);
}

function cacheablePrefixTokens(input: LintInput): number {
  return orderedCacheSubjects(input).reduce((sum, s) => sum + estimateTokens(s.text), 0);
}

function boostImpact(finding: Finding, input: LintInput): number {
  const base = finding.impactTokens ?? 0;
  if (base <= 0 || !finding.subjectId) return base;
  const ordered = orderedCacheSubjects(input);
  const index = ordered.findIndex((s) => s.id === finding.subjectId);
  if (index < 0) return base;
  const tail = ordered
    .slice(index + 1)
    .reduce((sum, s) => sum + estimateTokens(s.text), 0);
  return base + tail;
}

const GRADE_ORDER: Grade[] = ['F', 'D', 'C', 'B', 'A'];

/** Return the worse of two grades. */
function capGrade(grade: Grade, ceiling: Grade): Grade {
  return GRADE_ORDER.indexOf(grade) <= GRADE_ORDER.indexOf(ceiling) ? grade : ceiling;
}

function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (bySeverity !== 0) return bySeverity;
    return (b.impactTokens ?? 0) - (a.impactTokens ?? 0);
  });
}

export type { Rule };
