import type { LintResult } from '../core/types.js';

export function renderJson(result: LintResult, pretty = true): string {
  return JSON.stringify(result, null, pretty ? 2 : 0);
}
