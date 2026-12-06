import type { Finding, Grade, Severity } from './types.js';

const WEIGHTS: Record<Severity, number> = { error: 24, warn: 9, info: 3 };

/** Penalty is applied once per rule, at the highest severity that rule reported. */
export function computeScore(findings: Finding[]): number {
  const perRule = new Map<string, number>();
  for (const finding of findings) {
    const weight = WEIGHTS[finding.severity] ?? 0;
    perRule.set(finding.ruleId, Math.max(perRule.get(finding.ruleId) ?? 0, weight));
  }
  let penalty = 0;
  for (const value of perRule.values()) penalty += value;
  return Math.max(0, Math.min(100, 100 - penalty));
}

export function gradeOf(score: number): Grade {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/** Higher severity wins when the same rule fires many times. */
export function maxSeverity(a: Severity, b: Severity): Severity {
  const order: Record<Severity, number> = { info: 0, warn: 1, error: 2 };
  return order[a] >= order[b] ? a : b;
}
