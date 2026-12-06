import type { Rule } from '../core/types.js';
import {
  codeFenceMask,
  fileField,
  formatLine,
  impactTokensFrom,
  isDocumentationContext,
  iterateLines,
  snippetOf,
  subjectDetail,
} from './rule-utils.js';

export const TIMESTAMP_RULE_ID = 'cache/no-timestamp';

interface Pattern {
  label: string;
  re: RegExp;
  /** only useful when the same line is actually talking about the date or the clock */
  requiresDateContext?: boolean;
}

/**
 * Words that turn a bare `2025-12-11` into prompt context instead of a doc date or an API
 * version tag (`managed-agents-2026-04-01`, `(2025-12-11)`).
 */
const DATE_CONTEXT = /(?:\btoday\b|\bcurrent\b|\bnow\b|date\s+is|时间|日期|今天是|当前|服务器时间)/i;

/**
 * Literal clock values. They are only meaningful inside prompt text: a date in a price
 * table, a fixture or a changelog is data, not a prompt-cache problem. Rules that scan a
 * whole directory must not flag those, so literals are gated on the subject kind.
 */
const LITERAL_PATTERNS: Pattern[] = [
  { label: 'ISO datetime literal', re: /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?\b/ },
  // A bare date is usually a doc date or a version tag; it only breaks the cache when the
  // line is really about the date, so require a date-context word on the same line.
  {
    label: 'date literal',
    re: /\b(19|20)\d{2}[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/,
    requiresDateContext: true,
  },
  // Only HH:MM:SS counts: "at 9:00 sharp" and "9:41 ·" are prose times, not prompt clocks.
  // It still needs date context so "midnight (00:00:00)" in a tool description stays quiet.
  {
    label: 'clock time with seconds',
    re: /\b(?:[01]?\d|2[0-3]):[0-5]\d:[0-5]\d\b/,
    requiresDateContext: true,
  },
  { label: 'template now placeholder', re: /\{\{\s*(now|current_time|today|timestamp)\s*\}\}/i },
  // strftime formats are written so this pattern table does not match its own source text.
  { label: 'strftime format string', re: /%Y[-/]%m[-/]%d|%H[:]%M[:]%S/ },
];

/**
 * Prose hints. "当前时间、会话 ID 会在用户消息中提供" is an instruction, not a value, so a
 * hint only counts when the same line also carries a temporal value (or a {{ }} slot).
 */
const HINT_PATTERNS: Pattern[] = [
  { label: 'current time/date mention', re: /(current\s+(time|date)|当前时间|现在是|今天是|今天日期|服务器时间)/i },
];
const HINT_EVIDENCE = /\{\{[^{}]*\}\}|\b(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}|\b\d{1,2}:\d{2}(?::\d{2})?(?!\d)/;

/**
 * A line that narrates a past/runtime snapshot is an example of an output, not the live
 * value that will be re-rendered on the next call.
 */
const SNAPSHOT_WORDING = /\b(?:fetched|invoked|snapshot|was run|example)\b/i;

/**
 * Generator calls. A timestamp generator is a code-level cache risk in every subject kind:
 * when its value feeds the prompt, each call produces a different prefix.
 */
const GENERATOR_PATTERNS: Pattern[] = [
  { label: 'new Date call', re: /\bnew\s+Date\s*\(\s*\)/ },
  { label: 'Date.now call', re: /\bDate\.now\s*\(\s*\)/ },
  { label: 'time.time call', re: /\btime\.time\s*\(\s*\)/ },
  { label: 'datetime.now call', re: /\b(datetime|dt)\.now\s*\(/ },
  { label: 'moment call', re: /\bmoment\s*\(\s*\)/ },
  { label: 'Instant.now call', re: /\bInstant\.now\s*\(/ },
  { label: 'System.currentTimeMillis call', re: /\bSystem\.currentTimeMillis\s*\(/ },
];

export interface TimestampHit {
  label: string;
  /** UTF-16 index of the match inside the line */
  index: number;
  /** generator calls are reported in every subject kind; literals only in prompt text */
  generator: boolean;
}

/**
 * First timestamp signal on a line.
 *
 * `includeLiterals` must be false for source-code subjects: a literal date found there is
 * usually data (fixtures, price tables, changelogs), not prompt content.
 */
export function findTimestampHit(line: string, includeLiterals: boolean): TimestampHit | undefined {
  if (includeLiterals) {
    for (const { label, re, requiresDateContext } of LITERAL_PATTERNS) {
      if (requiresDateContext === true && !DATE_CONTEXT.test(line)) continue;
      const match = re.exec(line);
      if (match) return { label, index: match.index, generator: false };
    }
  }
  for (const { label, re } of GENERATOR_PATTERNS) {
    const match = re.exec(line);
    if (match) return { label, index: match.index, generator: true };
  }
  if (includeLiterals) {
    for (const { label, re } of HINT_PATTERNS) {
      const match = re.exec(line);
      if (match && HINT_EVIDENCE.test(line)) return { label, index: match.index, generator: false };
    }
  }
  return undefined;
}

export const noTimestampRule: Rule = {
  id: TIMESTAMP_RULE_ID,
  title: 'Timestamp injected into the cacheable prefix',
  description:
    'A clock value inside the system prompt or tool schema changes every request, so the provider can never reuse the cached prefix. Everything after it is re-billed at full input price.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-no-timestamp',
  detect(ctx) {
    for (const subject of ctx.subjects) {
      const isPrompt = subject.kind !== 'file';
      const fenceMask = isPrompt ? codeFenceMask(subject.text) : undefined;
      for (const line of iterateLines(subject.text)) {
        const hit = findTimestampHit(line.text, isPrompt);
        if (!hit) continue;
        // Examples in tool descriptions, fenced blocks and inline code document the format;
        // they are not the live value that changes between calls.
        if (isPrompt && fenceMask !== undefined) {
          if (isDocumentationContext(line.text, hit.index, fenceMask[line.index] === true)) continue;
          if (SNAPSHOT_WORDING.test(line.text)) continue;
        }
        ctx.report({
          subjectId: subject.id,
          ...fileField(subject),
          line: formatLine(subject, line.index),
          column: hit.index + 1,
          // A generator call in a code file is an indicator, not proof the value reaches
          // the prefix, so it is reported as a warning instead of blocking a build.
          ...(isPrompt ? {} : { severity: 'warn' }),
          message: isPrompt
            ? `${hit.label} found in the prefix — it changes between calls and breaks the cache.`
            : `${hit.label} in source code — if this value reaches the prompt prefix, the cache misses on every call.`,
          snippet: snippetOf(line.text),
          impactTokens: isPrompt ? impactTokensFrom(ctx, subject, line.offset + hit.index) : 0,
          suggestion: isPrompt
            ? 'Move volatile values out of the cached prefix: put the clock after the stable part, or send it in a user message / tool result instead of the system prompt.'
            : 'Generate the timestamp after the prefix is built, or pass it in the user turn; keep prompt-building code free of clock reads.',
          detail: subjectDetail(subject),
        });
      }
    }
  },
};
