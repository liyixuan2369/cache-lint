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

export const RANDOM_ID_RULE_ID = 'cache/no-random-id';

interface Pattern {
  label: string;
  re: RegExp;
}

/** Generator calls: every invocation produces a fresh value. */
const GENERATOR_PATTERNS: Pattern[] = [
  { label: 'Math.random call', re: /\bMath\.random\s*\(\s*\)/ },
  { label: 'crypto.randomUUID call', re: /\b(crypto\.)?randomUUID\s*\(\s*\)/ },
  { label: 'uuid call', re: /\buuid(v[1-7])?\s*\(\s*\)/i },
  { label: 'nanoid call', re: /\bnanoid\s*\(\s*\)/ },
  { label: 'uuid4 call', re: /\buuid4\s*\(\s*\)/ },
  { label: 'go uuid.New call', re: /\buuid\.New(String|Random)?\s*\(\)/ },
  { label: 'Java UUID.randomUUID call', re: /\bUUID\.randomUUID\s*\(/ },
];

/**
 * Field / prose mentions ("request_id: ..."). Weaker evidence than a generator call, and
 * only meaningful in prompt text — an id field in source code is not itself a cache bug.
 * The captured value must look like an identifier: `session_id: "Stable ..."` is prose.
 */
const FIELD_PATTERNS: Pattern[] = [
  {
    label: 'session/request id field',
    re: /\b(request|trace|span|session|correlation|conversation)[-_]?id\s*[:=]\s*['"]?([A-Za-z0-9][A-Za-z0-9_.:-]{5,})/i,
  },
];

export interface RandomIdHit {
  label: string;
  /** UTF-16 index of the match inside the line */
  index: number;
  generator: boolean;
}

/**
 * First random-identifier signal on a line.
 *
 * `includeFields` must be false for source-code subjects: generators are code-level risks,
 * but a bare `session_id:` field in code is usually just plumbing.
 */
export function findRandomIdHit(line: string, includeFields: boolean): RandomIdHit | undefined {
  for (const { label, re } of GENERATOR_PATTERNS) {
    const match = re.exec(line);
    if (match) return { label, index: match.index, generator: true };
  }
  if (includeFields) {
    for (const { label, re } of FIELD_PATTERNS) {
      const match = re.exec(line);
      if (!match) continue;
      const value = match[2] ?? '';
      // "Stable", "id", "..." are prose or placeholders; real ids carry digits.
      if (!/\d/.test(value) && value.length < 12) continue;
      return { label, index: match.index, generator: false };
    }
  }
  return undefined;
}

export const noRandomIdRule: Rule = {
  id: RANDOM_ID_RULE_ID,
  title: 'Random identifier injected into the cacheable prefix',
  description:
    'Request IDs, session IDs and UUIDs change on every call. If they live in the system prompt or tool definitions, every request misses the prompt cache.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-no-random-id',
  detect(ctx) {
    for (const subject of ctx.subjects) {
      const isCode = subject.kind === 'file';
      const fenceMask = isCode ? undefined : codeFenceMask(subject.text);
      for (const line of iterateLines(subject.text)) {
        const hit = findRandomIdHit(line.text, !isCode);
        if (!hit) continue;
        // Code snippets and format examples in prompt text document the field, they are
        // not the live value that changes per request.
        if (!isCode && fenceMask !== undefined) {
          if (isDocumentationContext(line.text, hit.index, fenceMask[line.index] === true)) continue;
        }
        ctx.report({
          subjectId: subject.id,
          ...fileField(subject),
          line: formatLine(subject, line.index),
          column: hit.index + 1,
          // A field mention is weaker evidence than a generator call, and a generator in
          // a code file only matters if the value reaches the prefix: both are warnings.
          ...(isCode || !hit.generator ? { severity: 'warn' } : {}),
          message: isCode
            ? `${hit.label} in source code — a freshly generated value in the prompt prefix defeats caching.`
            : `${hit.label} found in the prefix — a fresh value on every call kills prefix caching.`,
          snippet: snippetOf(line.text),
          impactTokens: isCode ? 0 : impactTokensFrom(ctx, subject, line.offset + hit.index),
          suggestion: isCode
            ? 'Generate identifiers after the prompt prefix is built, and keep fresh ids out of code that renders the prefix.'
            : 'Generate IDs after the cacheable prefix, or interpolate them into the user turn. For tool schemas, keep only static, deterministic fields in the prefix.',
          detail: subjectDetail(subject),
        });
      }
    }
  },
};
