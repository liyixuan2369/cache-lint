import type { Rule } from '../core/types.js';
import {
  fileField,
  formatLine,
  isCodeSubject,
  iterateLines,
  snippetOf,
  subjectDetail,
} from './rule-utils.js';

const PUSH_CALL = /\.\s*(?:unshift|push|splice)\s*\(/;
const SYSTEM_ROLE = /role\s*:\s*['"]system['"]/i;
const TYPE_SYSTEM = /type\s*:\s*['"]system['"]/i;
const LOOP = /\b(?:for|while)\s*\(|\.\s*(?:forEach|map|flatMap|reduce)\s*\(/;

export const multiSystemMessageRule: Rule = {
  id: 'cache/multi-system-message',
  title: 'More than one system message in the request',
  description:
    'Providers cache the prefix as one byte sequence. Two system messages, or a system message pushed inside a loop, mean the prefix is re-assembled on every turn and cache entries are hard to reuse.',
  category: 'cache',
  defaultSeverity: 'warn',
  docs: 'rules#cache-multi-system-message',
  detect(ctx) {
    const messagesSubject = ctx.subjects.find((subject) => subject.kind === 'messages');

    let systemCount = countSnapshotSystemMessages(ctx.snapshot?.messages);
    if (systemCount < 2 && messagesSubject !== undefined) {
      systemCount = countSerializedSystemMessages(messagesSubject.text);
    }
    if (systemCount >= 2) {
      ctx.report({
        ...(messagesSubject !== undefined ? { subjectId: messagesSubject.id } : {}),
        severity: 'warn',
        message: `Found ${systemCount} system messages in one request — the prefix is reassembled per turn, so cached prefix entries are hard to reuse.`,
        impactTokens: 0,
        suggestion:
          'Merge the instructions into a single system message; providers cache the prefix as one contiguous byte sequence.',
      });
    }

    for (const subject of ctx.subjects) {
      if (!isCodeSubject(subject)) continue;
      const lines = [...iterateLines(subject.text)];
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (line === undefined || !PUSH_CALL.test(line.text)) continue;
        const windowText = lines
          .slice(Math.max(0, i - 4), Math.min(lines.length, i + 5))
          .map((entry) => entry.text)
          .join('\n');
        if (!SYSTEM_ROLE.test(windowText) && !TYPE_SYSTEM.test(windowText)) continue;
        if (!LOOP.test(windowText)) continue;
        ctx.report({
          subjectId: subject.id,
          ...fileField(subject),
          line: formatLine(subject, line.index),
          severity: 'warn',
          message: 'A system message is pushed inside a loop — the prefix is rewritten every iteration/turn.',
          snippet: snippetOf(line.text),
          impactTokens: 0,
          suggestion:
            'Build the system message once before the loop and keep the loop body to non-prefix content.',
          detail: subjectDetail(subject),
        });
      }
    }
  },
};

function countSnapshotSystemMessages(messages: unknown): number {
  if (!Array.isArray(messages)) return 0;
  let count = 0;
  for (const message of messages) {
    const role = typeof message === 'object' && message !== null
      ? (message as { role?: unknown }).role
      : undefined;
    if (typeof role === 'string' && role.toLowerCase() === 'system') count += 1;
  }
  return count;
}

function countSerializedSystemMessages(text: string): number {
  let count = 0;
  for (const line of iterateLines(text)) {
    if (/^\s*\[system\]/i.test(line.text)) count += 1;
  }
  return count;
}
