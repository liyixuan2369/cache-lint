import type { LintResult } from '../core/types.js';
import { formatCny } from '../cost/estimate.js';

export interface TerminalOptions {
  color: boolean;
  locale: 'en' | 'zh';
}

const C = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  red: '\u001b[31m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  blue: '\u001b[36m',
  magenta: '\u001b[35m',
  gray: '\u001b[90m',
};

const GRADE_COLOR: Record<string, keyof typeof C> = {
  A: 'green',
  B: 'green',
  C: 'yellow',
  D: 'red',
  F: 'red',
};

const L = {
  en: {
    score: 'score',
    grade: 'grade',
    findings: 'findings',
    noFindings: 'No problems found — your prefix looks cache-friendly.',
    cost: 'Estimated waste',
    perCall: 'per call',
    perDay: 'per day',
    perMonth: 'per month',
    tokens: 'tokens re-billed every call',
    model: 'model',
    calls: 'calls/day',
    next: 'Next steps',
    prefix: 'Prefix stability',
    stable: 'stable prefix',
    diverges: 'diverges at line',
    series: 'Request log',
    ceiling: 'cache ceiling',
    requests: 'requests',
    median: 'median stability',
  },
  zh: {
    score: '评分',
    grade: '等级',
    findings: '问题',
    noFindings: '没有发现问题 —— 你的前缀对缓存友好。',
    cost: '预估浪费',
    perCall: '每次',
    perDay: '每天',
    perMonth: '每月',
    tokens: '每次调用被重复计费的 token',
    model: '模型',
    calls: '日均调用',
    next: '下一步',
    prefix: '前缀稳定性',
    stable: '稳定前缀',
    diverges: '分歧出现在第',
    series: '请求日志',
    ceiling: '缓存天花板',
    requests: '次请求',
    median: '相邻稳定度中位',
  },
} as const;

export function renderTerminal(result: LintResult, options: TerminalOptions): string {
  const t = L[options.locale] ?? L.zh;
  const paint = (code: keyof typeof C, text: string) => (options.color ? `${C[code]}${text}${C.reset}` : text);
  const lines: string[] = [];

  lines.push('');
  lines.push(
    `${paint('bold', 'cache-lint')} ${paint('gray', `v${result.tool.version}`)}  ${paint('gray', '·')}  ${result.target}`,
  );
  lines.push(
    paint('gray', '─'.repeat(64)),
  );

  const gradeColor = GRADE_COLOR[result.grade] ?? 'yellow';
  const bar = progressBar(result.score, options.color);
  lines.push(
    `  ${t.score} ${paint(gradeColor, `${result.score}`.padStart(3))}/100   ${bar}   ${paint('bold', result.grade)}`,
  );
  lines.push(
    `  ${paint('gray', `${result.summary.errors} error · ${result.summary.warnings} warn · ${result.summary.infos} info · ${result.summary.rulesTriggered} rules`)}`,
  );
  lines.push('');

  if (result.prefix) {
    const pct = Math.round(result.prefix.stability * 100);
    lines.push(
      `  ${t.prefix}  ${paint(pct >= 90 ? 'green' : pct >= 70 ? 'yellow' : 'red', `${pct}%`)}` +
        paint('gray', `  (${result.prefix.stableTokens}/${result.prefix.totalTokens} tokens; ${t.diverges} ${result.prefix.divergeLine})`),
    );
    if (result.prefix.divergeText) {
      lines.push(paint('gray', `    ↳ ${result.prefix.divergeText}`));
    }
    lines.push('');
  }

  if (result.series) {
    const series = result.series;
    const pct = Math.round(series.ceiling * 100);
    lines.push(
      `  ${t.series}  ${series.requests} ${t.requests}  ·  ${t.ceiling} ` +
        paint(pct >= 80 ? 'green' : pct >= 50 ? 'yellow' : 'red', `${pct}%`) +
        paint('gray', `  (${series.commonTokens}/${series.maxTokens} tokens)`),
    );
    lines.push(
      paint('gray', `  ${t.median} ${Math.round(series.medianStability * 100)}%  ·  worst #${series.worstPair.index} (${series.worstPair.divergeText || '—'})`),
    );
    lines.push('');
  }

  if (result.findings.length === 0) {
    lines.push(`  ${paint('green', '✓')} ${t.noFindings}`);
  } else {
    lines.push(`  ${paint('bold', t.findings)} (${result.findings.length})`);
    for (const finding of result.findings) {
      const icon =
        finding.severity === 'error' ? paint('red', '✖') : finding.severity === 'warn' ? paint('yellow', '▲') : paint('blue', 'ℹ');
      const where = formatWhere(finding);
      lines.push('');
      lines.push(`  ${icon} ${paint('bold', finding.title)} ${paint('gray', `[${finding.ruleId}]`)}`);
      if (where) lines.push(`    ${paint('gray', where)}`);
      lines.push(`    ${finding.message}`);
      if (finding.snippet) lines.push(`    ${paint('gray', '>')} ${paint('dim', finding.snippet)}`);
      if (finding.impactTokens && finding.impactTokens > 0) {
        lines.push(`    ${paint('magenta', `≈ ${finding.impactTokens} tokens/call`)} ${paint('gray', 'at risk')}`);
      }
      if (finding.suggestion) lines.push(`    ${paint('green', '→')} ${finding.suggestion}`);
    }
  }

  if (result.cost && result.cost.wastedTokensPerCall > 0) {
    lines.push('');
    lines.push(paint('gray', '─'.repeat(64)));
    lines.push(
      `  ${paint('bold', t.cost)}  ${paint('red', formatCny(result.cost.wastedPerMonth))}${paint('gray', ` / ${t.perMonth}`)}` +
        paint('gray', `  · ${t.perDay} ${formatCny(result.cost.wastedPerDay)}  · ${t.perCall} ${formatCny(result.cost.wastedPerCall)}`),
    );
    lines.push(
      paint('gray', `  ${result.cost.wastedTokensPerCall} ${t.tokens} × ${t.calls} ${result.callsPerDay} × ${t.model} ${result.model} (¥${result.cost.inputPricePerMTok}/M input)`),
    );
  }

  if (result.findings.length > 0) {
    lines.push('');
    lines.push(`  ${paint('bold', t.next)}`);
    lines.push(paint('gray', `  · cache-lint ${result.target} --markdown   # paste into a PR`));
    lines.push(paint('gray', `  · cache-lint ${result.target} --badge cache-lint.svg`));
    lines.push(paint('gray', `  · docs/rules.md  ${'# every rule explained'}`));
  }
  lines.push('');
  return lines.join('\n');
}

function progressBar(score: number, color: boolean): string {
  const width = 20;
  const filled = Math.round((score / 100) * width);
  const raw = '█'.repeat(filled) + '░'.repeat(width - filled);
  if (!color) return raw;
  const code = score >= 75 ? C.green : score >= 50 ? C.yellow : C.red;
  return `${code}${raw}${C.reset}`;
}

function formatWhere(finding: { file?: string; line?: number; column?: number; subjectId?: string }): string {
  const location = finding.line ? `:${finding.line}${finding.column ? `:${finding.column}` : ''}` : '';
  if (finding.file) return `${finding.file}${location}`;
  if (finding.subjectId) return `${finding.subjectId}${location}`;
  return location.replace(/^:/, 'line ');
}
