/** Severity levels used across findings. */
export type Severity = 'error' | 'warn' | 'info';

/** Rule families. */
export type RuleCategory = 'cache' | 'cost' | 'tooling' | 'safety';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

/** A single problem found by a rule. */
export interface Finding {
  ruleId: string;
  title: string;
  severity: Severity;
  message: string;
  detail?: string;
  /** which subject (system prompt / tools / file) produced it */
  subjectId?: string;
  file?: string;
  line?: number;
  column?: number;
  snippet?: string;
  suggestion?: string;
  /** estimated input tokens wasted per call because of this finding */
  impactTokens?: number;
  docs?: string;
}

/** A normalized blob of text that rules scan. */
export interface Subject {
  id: string;
  kind: 'system' | 'tools' | 'messages' | 'file';
  text: string;
  file?: string;
  /** line number of the first line of `text` inside `file` (1-based) */
  lineOffset?: number;
}

export interface Message {
  role: string;
  content: string;
}

export type ToolDefinition = Record<string, unknown>;

/** The structured input read from an `agent.json`-style snapshot. */
export interface AgentSnapshot {
  name?: string;
  model?: string;
  system?: string;
  tools?: ToolDefinition[];
  messages?: Message[];
  callsPerDay?: number;
}

export interface SeriesAnalysis {
  requests: number;
  /** characters shared by every request (the only cacheable part) */
  commonChars: number;
  /** tokens shared by every request */
  commonTokens: number;
  /** tokens of the largest request prefix */
  maxTokens: number;
  /** commonTokens / maxTokens — the hard ceiling on cache hits */
  ceiling: number;
  /** median stability between consecutive requests, 0..1 */
  medianStability: number;
  minStability: number;
  worstPair: { index: number; stability: number; divergeLine: number; divergeText: string };
  stabilityByRequest: number[];
}

export interface LintInput {
  /** where the input came from (path or '<stdin>') */
  target: string;
  subjects: Subject[];
  snapshot?: AgentSnapshot;
  /** two snapshots, when the user asked for a prefix diff */
  diff?: { a: AgentSnapshot; b: AgentSnapshot };
  /** many snapshots, when the input is a request log */
  series?: AgentSnapshot[];
}

export interface PrefixAnalysis {
  /** characters identical from the start of both prefixes */
  commonPrefixChars: number;
  /** length of the shorter prefix */
  minLength: number;
  /** character index where the two prefixes diverge */
  divergeAt: number;
  /** 1-based line in the first prefix where divergence starts */
  divergeLine: number;
  /** the line text at the divergence point */
  divergeText: string;
  /** estimated tokens that stay cacheable */
  stableTokens: number;
  /** estimated tokens of the whole prefix */
  totalTokens: number;
  /** stableTokens / totalTokens, 0..1 */
  stability: number;
  /** estimated tokens that are re-billed on every call */
  unstableTokens: number;
}

export interface LintOptions {
  /** model id from the AI Ping price table */
  model?: string;
  /** how many requests per day the agent serves (for cost math) */
  callsPerDay?: number;
  /** per-rule overrides: 'off' disables, otherwise forces the severity */
  rules?: Record<string, 'off' | Severity>;
  /** ignore findings whose impact is below this many tokens */
  minImpact?: number;
  /** output language for human-facing text */
  locale?: 'en' | 'zh';
  /** enable the experimental runtime sampler */
  experimentalSampler?: boolean;
}

export interface RuleReport {
  message: string;
  title?: string;
  severity?: Severity;
  detail?: string;
  subjectId?: string;
  file?: string;
  line?: number;
  column?: number;
  snippet?: string;
  suggestion?: string;
  impactTokens?: number;
}

export interface RuleContext {
  input: LintInput;
  subjects: Subject[];
  snapshot?: AgentSnapshot;
  prefix?: PrefixAnalysis;
  series?: SeriesAnalysis;
  options: ResolvedOptions;
  report(finding: RuleReport): void;
  /** helpers shared by rules */
  helpers: RuleHelpers;
}

export interface RuleHelpers {
  estimateTokens(text: string): number;
  lineColAt(text: string, index: number): { line: number; column: number };
  allText(): string;
  subjectText(kind: Subject['kind']): string;
}

export interface Rule {
  id: string;
  title: string;
  description: string;
  category: RuleCategory;
  defaultSeverity: Severity;
  docs?: string;
  detect(ctx: RuleContext): void;
}

export interface ResolvedOptions {
  model: string;
  callsPerDay: number;
  minImpact: number;
  locale: 'en' | 'zh';
  rules: Record<string, 'off' | Severity>;
}

export interface CostEstimate {
  currency: 'CNY';
  model: string;
  inputPricePerMTok: number;
  callsPerDay: number;
  wastedTokensPerCall: number;
  wastedPerCall: number;
  wastedPerDay: number;
  wastedPerMonth: number;
}

export interface LintSummary {
  errors: number;
  warnings: number;
  infos: number;
  rulesTriggered: number;
  totalFindings: number;
}

export interface LintResult {
  tool: { name: string; version: string };
  target: string;
  model: string;
  callsPerDay: number;
  score: number;
  grade: Grade;
  findings: Finding[];
  summary: LintSummary;
  prefix?: PrefixAnalysis;
  series?: SeriesAnalysis;
  cost?: CostEstimate;
  generatedAt: string;
}
