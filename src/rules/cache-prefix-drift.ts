import type { Rule } from '../core/types.js';

export const prefixDriftRule: Rule = {
  id: 'cache/prefix-drift',
  title: 'Prefix changed between two recorded requests',
  description:
    'When two snapshots are supplied, cache-lint measures the common prefix directly. A short common prefix means most of the prompt is re-billed on every call.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-prefix-drift',
  detect(ctx) {
    const prefix = ctx.prefix;
    if (!prefix) return;
    const pct = Math.round(prefix.stability * 100);
    if (prefix.stability >= 0.98) return;
    const severity = prefix.stability < 0.7 ? 'error' : prefix.stability < 0.9 ? 'warn' : 'info';
    ctx.report({
      severity,
      message: `Only ${pct}% of the prefix is stable — the two requests diverge at line ${prefix.divergeLine}.`,
      detail: prefix.divergeText ? `first difference: ${prefix.divergeText}` : undefined,
      snippet: prefix.divergeText,
      impactTokens: prefix.unstableTokens,
      suggestion:
        'Move everything that differs between the two requests after the shared prefix. Stable content first, volatile content last.',
    });
  },
};
