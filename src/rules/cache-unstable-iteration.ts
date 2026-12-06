import type { Rule } from '../core/types.js';
import {
  fileField,
  formatLine,
  isCodeSubject,
  iterateLines,
  snippetOf,
  subjectDetail,
} from './rule-utils.js';

interface IterationPattern {
  label: string;
  re: RegExp;
  /** only interesting next to a `new Map(...)` / `new Set(...)` in the same window */
  requiresContainer?: boolean;
}

const ITERATION_PATTERNS: IterationPattern[] = [
  { label: 'Object.keys/values/entries iteration', re: /\bObject\s*\.\s*(?:keys|values|entries)\s*\(/ },
  { label: 'for...in loop', re: /\bfor\s*\(\s*(?:const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s+[^)]*\)/ },
  { label: 'iteration over entry pairs (Map)', re: /\bfor\s*\(\s*(?:const|let|var)\s*\[[^\]]*\]\s+of\s+/ },
  {
    label: 'spread of an unordered collection',
    re: /\.\.\.\s*(?:new\s+(?:Set|Map)\s*\(|[A-Za-z_$][\w$]*\s*\.\s*(?:values|keys|entries)\s*\()/,
  },
  { label: 'Map/Set iteration method', re: /\.\s*(?:forEach|entries|values|keys)\s*\(/, requiresContainer: true },
];

const CONTEXT = /\b(?:prompt|system|messages?|tools?|tool_?definitions|function_?definitions)\b/i;
const UNORDERED_CONTAINER = /\bnew\s+(?:Map|Set)\s*[<(]|\b(?:Map|Set)\s*</;
/** Lines that cache/tool-order already reports as "tools built from an unordered container". */
const TOOL_ORDER_OWNED = /\bObject\s*\.\s*(?:keys|values|entries)\s*\(|\bnew\s+(?:Map|Set)\s*[<(]/;
const TOOLS_ONLY = /\btools?\b|tool_?definitions|function_?definitions/i;
const PROMPT_WORD = /\b(?:prompt|system|messages?)\b/i;

export const unstableIterationRule: Rule = {
  id: 'cache/unstable-iteration',
  title: 'Prompt or tool list built by iterating an unordered collection',
  description:
    'Object.keys/values/entries, for...in, Map iteration and Set spreads have no guaranteed order. If the result is concatenated into the prompt or the tool list, the serialized prefix can change between runs and invalidate the cache.',
  category: 'cache',
  defaultSeverity: 'warn',
  docs: 'rules#cache-unstable-iteration',
  detect(ctx) {
    for (const subject of ctx.subjects) {
      if (!isCodeSubject(subject)) continue;
      const lines = [...iterateLines(subject.text)];
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (line === undefined) continue;
        const windowText = lines
          .slice(Math.max(0, i - 3), Math.min(lines.length, i + 4))
          .map((entry) => entry.text)
          .join('\n');
        if (!CONTEXT.test(windowText)) continue;
        // cache/tool-order owns the "tool list from Object.keys/new Map" case; do not
        // report the same line twice. Lines that also mention the prompt stay here,
        // because that is the prompt-building case this rule is about.
        if (TOOL_ORDER_OWNED.test(line.text) && TOOLS_ONLY.test(windowText) && !PROMPT_WORD.test(windowText)) continue;

        for (const pattern of ITERATION_PATTERNS) {
          if (!pattern.re.test(line.text)) continue;
          if (pattern.requiresContainer === true && !UNORDERED_CONTAINER.test(windowText)) continue;
          ctx.report({
            subjectId: subject.id,
            ...fileField(subject),
            line: formatLine(subject, line.index),
            message: `The prompt/tool list is assembled by ${pattern.label} — iteration order is not guaranteed, so the serialized prefix can change between calls.`,
            snippet: snippetOf(line.text),
            impactTokens: 0,
            suggestion:
              'Sort the iterated result (e.g. by tool name) or emit from a fixed array before serializing it into the prompt.',
            detail: `${subjectDetail(subject)} · cache impact depends on the runtime order`,
          });
          break;
        }
      }
    }
  },
};
