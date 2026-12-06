import type { SeriesAnalysis } from './types.js';
import { estimateTokens } from './tokenize.js';
import { commonPrefixLength, lineColAt, lineTextAt } from './prefix.js';

/**
 * Given the cacheable prefix of N real requests, work out the ceiling:
 * the longest prefix shared by *all* of them is the only part that can ever be cached.
 * Anything after the first divergence is re-billed on every single call.
 */
export function computeSeriesAnalysis(prefixes: string[]): SeriesAnalysis {
  const usable = prefixes.filter((p) => p.length > 0);
  if (usable.length === 0) {
    return {
      requests: 0,
      commonChars: 0,
      commonTokens: 0,
      maxTokens: 0,
      ceiling: 0,
      medianStability: 0,
      minStability: 0,
      worstPair: { index: 1, stability: 0, divergeLine: 1, divergeText: '' },
      stabilityByRequest: [],
    };
  }

  let common = usable[0] ?? '';
  for (const prefix of usable.slice(1)) {
    common = common.slice(0, commonPrefixLength(common, prefix));
  }

  const tokenCounts = usable.map((p) => estimateTokens(p));
  const maxTokens = Math.max(...tokenCounts);
  const commonTokens = estimateTokens(common);

  const pairs: Array<{ index: number; stability: number; divergeLine: number; divergeText: string }> = [];
  for (let i = 1; i < usable.length; i++) {
    const previous = usable[i - 1] ?? '';
    const current = usable[i] ?? '';
    const shared = commonPrefixLength(previous, current);
    const base = Math.max(1, estimateTokens(previous));
    pairs.push({
      index: i,
      stability: Math.min(1, estimateTokens(previous.slice(0, shared)) / base),
      divergeLine: lineColAt(previous, shared).line,
      divergeText: lineTextAt(previous, shared).trim().slice(0, 160),
    });
  }

  const stabilityByRequest = usable.map((prefix) =>
    Math.min(1, estimateTokens(prefix.slice(0, commonPrefixLength(common, prefix))) / Math.max(1, estimateTokens(prefix))),
  );

  const sorted = [...pairs].sort((a, b) => a.stability - b.stability);
  const worstPair = sorted[0] ?? { index: 1, stability: 0, divergeLine: 1, divergeText: '' };
  const stabilities = pairs.map((p) => p.stability).sort((a, b) => a - b);
  const medianStability = stabilities.length === 0 ? 0 : stabilities[Math.floor(stabilities.length / 2)] ?? 0;

  return {
    requests: usable.length,
    commonChars: common.length,
    commonTokens,
    maxTokens,
    ceiling: maxTokens === 0 ? 0 : Math.min(1, commonTokens / maxTokens),
    medianStability,
    minStability: worstPair.stability,
    worstPair,
    stabilityByRequest,
  };
}

/** The cacheable prefix of a request: system prompt followed by tool schemas. */
export function prefixOf(system: string | undefined, tools: unknown): string {
  const head = system ?? '';
  const tail = tools === undefined ? '' : JSON.stringify(tools, null, 2);
  return head + (tail ? '\n' + tail : '');
}
