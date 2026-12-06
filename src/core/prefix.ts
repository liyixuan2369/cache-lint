import type { PrefixAnalysis } from './types.js';
import { estimateTokens } from './tokenize.js';

/** Number of leading UTF-16 code units shared by both strings. */
export function commonPrefixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/** Common suffix length (not used for cache math, useful for diagnostics). */
export function commonSuffixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a.charCodeAt(a.length - 1 - i) === b.charCodeAt(b.length - 1 - i)) i++;
  return i;
}

/** 1-based line/column for a UTF-16 index. */
export function lineColAt(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const limit = Math.min(index, text.length);
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

/** The text of the line containing `index`. */
export function lineTextAt(text: string, index: number): string {
  const start = text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
  const end = text.indexOf('\n', index);
  const stop = end === -1 ? text.length : end;
  return text.slice(start, stop);
}

/**
 * Compare two request prefixes (system prompt + serialized tools) and work out how much
 * of the prefix survives prompt caching.
 *
 * This models prefix caching as a pure common-prefix problem, which is how every major
 * provider implements it today (OpenAI, Anthropic, DeepSeek, Qwen, Kimi).
 */
export function analyzePrefix(a: string, b: string): PrefixAnalysis {
  const common = commonPrefixLength(a, b);
  const minLength = Math.min(a.length, b.length);
  const divergeAt = common;
  const { line } = lineColAt(a, divergeAt);
  const stableTokens = estimateTokens(a.slice(0, common));
  const totalTokens = estimateTokens(a);
  const stability = totalTokens === 0 ? 1 : Math.min(1, stableTokens / totalTokens);
  return {
    commonPrefixChars: common,
    minLength,
    divergeAt,
    divergeLine: line,
    divergeText: lineTextAt(a, divergeAt).trim().slice(0, 200),
    stableTokens,
    totalTokens,
    stability,
    unstableTokens: Math.max(0, totalTokens - stableTokens),
  };
}

/** Build the cacheable prefix of a snapshot: system prompt followed by tool definitions. */
export function snapshotPrefix(system: string | undefined, tools: unknown): string {
  const head = system ?? '';
  const tail = tools === undefined ? '' : JSON.stringify(tools, null, 2);
  return head + (tail ? '\n' + tail : '');
}
