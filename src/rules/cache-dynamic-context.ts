import type { Rule } from '../core/types.js';
import { findTimestampHit, TIMESTAMP_RULE_ID } from './cache-no-timestamp.js';
import { findRandomIdHit, RANDOM_ID_RULE_ID } from './cache-no-random-id.js';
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

interface ContextPattern {
  re: RegExp;
  /** capture group holding the concrete value; defaults to the whole match */
  valueGroup?: number;
  /** drop the match when the captured text looks like a list, not a value */
  reject?: RegExp;
}

/** At most this many findings per subject: one per offending line, first lines first. */
const MAX_FINDINGS_PER_SUBJECT = 3;

/**
 * Per-request identity that is interpolated into the cacheable prefix.
 *
 * Timestamps and random ids are deliberately absent: those are owned by
 * cache/no-timestamp and cache/no-random-id, and "first rule wins" keeps one line
 * from being reported twice.
 */
const PATTERNS: ContextPattern[] = [
  {
    // Identifier boundaries, not \b: `session_id` must match, `requested` must not.
    re: /\{\{[^{}]*?(?<![A-Za-z0-9])(?:user|usr|tenant|session|request|req|trace|account|customer|email|profile|auth|uid|visitor|locale|timezone|client)(?![A-Za-z0-9])[^{}]*\}\}/i,
    // `{{user, feedback, project, reference}}` is a type list in docs, not a placeholder.
    reject: /[,;]/,
  },
  {
    re: /\$\{[^{}]*?(?<![A-Za-z0-9])(?:user|usr|tenant|session|request|req|trace|account|customer|email|profile|auth)(?![A-Za-z0-9])[^{}]*\}/i,
  },
  {
    re: /\b(?:tr|req|sess|trace|span|corr)_[0-9a-f]{6,}\b/i,
  },
  {
    re: /\b[\w.%+-]+@(?:example\.(?:com|org|net)|test\.(?:com|org|net)|demo\.(?:com|org|net)|mailinator\.com|localhost)\b/i,
  },
  {
    re: /\btenant[_-][0-9a-z]{4,}\b/i,
  },
  {
    re: /(?:用户|客户|买家)\s*[:：][^\n]{0,80}?[<\s]([\w.+-]+@[\w.-]+\.[A-Za-z]{2,})/,
    valueGroup: 1,
  },
];

/** Global copies, so every placeholder on a line is captured, not only the first one. */
const GLOBAL_PATTERNS = PATTERNS.map((pattern) => ({
  ...pattern,
  re: new RegExp(pattern.re.source, pattern.re.flags.includes('g') ? pattern.re.flags : `${pattern.re.flags}g`),
}));

export const dynamicContextRule: Rule = {
  id: 'cache/dynamic-context',
  title: 'Per-request user/tenant context injected into the cacheable prefix',
  description:
    'Session ids, tenant ids, trace ids and user identities change per request or per user. When they are interpolated into the system prompt or tool definitions, every call produces a different prefix and nothing can be cached.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-dynamic-context',
  detect(ctx) {
    const timestampRuleOff = ctx.options.rules[TIMESTAMP_RULE_ID] === 'off';
    const randomIdRuleOff = ctx.options.rules[RANDOM_ID_RULE_ID] === 'off';

    for (const subject of ctx.subjects) {
      // Literal values are prompt text only; a template interpolation of user.email in
      // code is still a prompt risk.
      const includeLiterals = subject.kind !== 'file';
      const fenceMask = includeLiterals ? codeFenceMask(subject.text) : undefined;
      let reported = 0;
      for (const line of iterateLines(subject.text)) {
        if (reported >= MAX_FINDINGS_PER_SUBJECT) break;
        // "First rule wins": these rules are registered before this one, so a line they
        // already report is left to them instead of double-reporting the same location.
        if (!timestampRuleOff && findTimestampHit(line.text, includeLiterals) !== undefined) continue;
        if (!randomIdRuleOff && findRandomIdHit(line.text, includeLiterals) !== undefined) continue;

        // One finding per line, with every volatile value on that line merged into it.
        const values: string[] = [];
        const seen = new Set<string>();
        let column = 1;
        for (const { re, valueGroup, reject } of GLOBAL_PATTERNS) {
          for (const match of line.text.matchAll(re)) {
            if (values.length === 0) column = (match.index ?? 0) + 1;
            const value = valueGroup !== undefined ? match[valueGroup] : match[0];
            if (typeof value !== 'string' || value.length === 0 || seen.has(value)) continue;
            if (reject !== undefined && reject.test(match[0])) continue;
            seen.add(value);
            values.push(value);
          }
        }
        if (values.length === 0) continue;
        // Documented examples in fenced blocks / inline code are not live request values.
        if (fenceMask !== undefined && isDocumentationContext(line.text, column - 1, fenceMask[line.index] === true)) {
          continue;
        }

        const message =
          values.length === 1
            ? `Volatile value ${values[0]} in the cacheable prefix — it is per-request state, so the cached prefix never hits.`
            : `${values.length} volatile values in the prefix: ${values.join(', ')} — they change per request, so the cached prefix never hits.`;
        ctx.report({
          subjectId: subject.id,
          ...fileField(subject),
          line: formatLine(subject, line.index),
          column,
          message,
          snippet: snippetOf(line.text),
          impactTokens: impactTokensFrom(ctx, subject, line.offset),
          suggestion:
            'Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.',
          detail: subjectDetail(subject),
        });
        reported += 1;
      }
    }
  },
};
