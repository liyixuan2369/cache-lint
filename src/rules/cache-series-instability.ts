import type { Rule } from '../core/types.js';

export const seriesInstabilityRule: Rule = {
  id: 'cache/series-instability',
  title: 'Multiple real requests share almost no prefix',
  description:
    'When a request log is supplied, cache-lint measures the longest prefix shared by every request. That is a hard ceiling on cache hits: anything after the first divergence is re-billed on every call.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-series-instability',
  detect(ctx) {
    const series = ctx.series;
    if (!series || series.requests < 2) return;
    const pct = Math.round(series.ceiling * 100);
    const median = Math.round(series.medianStability * 100);
    if (series.ceiling >= 0.95) return;

    const severity = series.ceiling < 0.5 ? 'error' : series.ceiling < 0.8 ? 'warn' : 'info';
    ctx.report({
      severity,
      message: `Across ${series.requests} requests only ${pct}% of the prefix ever repeats — the other ${100 - pct}% is re-billed every call.`,
      detail:
        `common prefix: ${series.commonTokens}/${series.maxTokens} tokens; ` +
        `median stability between consecutive requests: ${median}%`,
      snippet: series.worstPair.divergeText
        ? `worst pair #${series.worstPair.index}: ${series.worstPair.divergeText}`
        : undefined,
      impactTokens: Math.max(0, series.maxTokens - series.commonTokens),
      suggestion:
        'Work out what changes between requests and move it after the shared prefix. If nothing can move, caching cannot help this workload — cut the prefix or switch to a model with cheaper input.',
    });
  },
};
