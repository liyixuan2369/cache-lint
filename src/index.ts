/**
 * cache-lint — find what silently kills your prompt cache.
 *
 * Programmatic API:
 *   import { lint, loadInput, renderMarkdown } from 'cache-lint';
 *   const result = lint(loadInput('./agent.json'), { model: 'DeepSeek-V4-Flash', callsPerDay: 5000 });
 */
export { lint, resolveOptions, VERSION, TOOL_NAME } from './core/analyze.js';
export { loadInput, loadDiffInput, loadSeries, loadSeriesInput, isSeriesPath, looksLikeJsonArray, loadSnapshot, readJsonSnapshot, isAgentSnapshot, subjectsFromSnapshot } from './core/loader.js';
export { normalizeSnapshot, snapshotToJson } from './core/normalize.js';
export { listRules, getRule } from './core/registry.js';
export { estimateTokens, stableStringify } from './core/tokenize.js';
export { analyzePrefix, commonPrefixLength, lineColAt, lineTextAt, snapshotPrefix } from './core/prefix.js';
export { computeSeriesAnalysis, prefixOf } from './core/series.js';
export { computeScore, gradeOf } from './core/score.js';
export { estimateCost, formatCny } from './cost/estimate.js';
export { loadPrices, findPrice, suggestModels, DEFAULT_MODEL } from './cost/prices.js';
export { renderTerminal, renderMarkdown, renderJson, renderBadge } from './report/index.js';
export { builtinRules } from './rules/index.js';

export type {
  AgentSnapshot,
  CostEstimate,
  Finding,
  Grade,
  LintInput,
  LintOptions,
  LintResult,
  LintSummary,
  Message,
  PrefixAnalysis,
  ResolvedOptions,
  Rule,
  RuleCategory,
  RuleContext,
  RuleHelpers,
  SeriesAnalysis,
  Severity,
  Subject,
  ToolDefinition,
} from './core/types.js';
export type { ModelPrice } from './cost/prices.js';
export type { BadgeOptions } from './report/badge.js';
export type { TerminalOptions } from './report/terminal.js';
