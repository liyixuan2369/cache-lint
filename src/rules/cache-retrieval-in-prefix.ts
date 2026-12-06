import type { Rule } from '../core/types.js';

/**
 * RAG agents often paste retrieved chunks into the system prompt, *before* the instructions.
 * Every retrieval changes the text, so the whole prefix (instructions + tool schemas) misses.
 * Instructions are cheap to keep stable; retrieved context is the part that must move.
 */
const MARKERS: Array<{ label: string; re: RegExp }> = [
  { label: 'retrieved-context heading', re: /(知识片段|检索到|检索结果|以下是?(相关)?(资料|文档|片段)|参考资料|引用资料)/ },
  { label: 'retrieved-context heading (en)', re: /\b(retrieved (documents?|context|chunks?)|context:|references:|knowledge base|relevant (documents?|passages?))\s*$/i },
  { label: 'chunk id line', re: /^\s*\[(doc|chunk|passage|source|ref)[_-]?\d{1,6}\]/i },
];

export const retrievalInPrefixRule: Rule = {
  id: 'cache/retrieval-in-prefix',
  title: 'Retrieved context pasted into the cacheable prefix',
  description:
    'Retrieved documents change on every request. When they sit inside the system prompt (especially before the instructions), the entire prefix — instructions and tool schemas included — misses the cache on every call.',
  category: 'cache',
  defaultSeverity: 'error',
  docs: 'rules#cache-retrieval-in-prefix',
  detect(ctx) {
    for (const subject of ctx.subjects) {
      if (subject.kind !== 'system' && subject.kind !== 'messages') continue;
      const lines = subject.text.split('\n');
      let firstOffset: number | undefined;
      let firstLine = 0;
      let firstSnippet = '';
      let marker: string | undefined;
      let chunkLines = 0;
      let offset = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        let hit: string | undefined;
        for (const { label, re } of MARKERS) {
          if (re.test(line)) {
            hit = label;
            break;
          }
        }
        if (hit && firstOffset === undefined) {
          firstOffset = offset;
          firstLine = i + 1;
          firstSnippet = line.trim().slice(0, 160);
          marker = hit;
        }
        if (/^\s*\[(doc|chunk|passage|source|ref)[_-]?\d{1,6}\]/i.test(line)) chunkLines++;
        offset += line.length + 1;
      }

      // A single heading without any chunk payload is usually documentation, not retrieval.
      if (firstOffset === undefined) continue;
      const retrievalEvidence = /检索|retrieved|chunks?|doc_[0-9]|\bdoc\b/i.test(subject.text);
      if (chunkLines === 0 && !retrievalEvidence) continue;

      const impact = ctx.helpers.estimateTokens(subject.text.slice(firstOffset));
      ctx.report({
        subjectId: subject.id,
        ...(subject.file !== undefined ? { file: subject.file } : {}),
        line: firstLine + (subject.lineOffset ?? 0),
        message: `Retrieved context starts here (${marker}). It changes on every request, so everything after it is re-billed.`,
        snippet: firstSnippet,
        impactTokens: impact,
        suggestion:
          'Put the stable instructions and tool schemas first, and send retrieved chunks in the user message (or as a tool result). The retrieval will still change — but it will sit after the cacheable prefix.',
        detail: chunkLines > 0 ? `${chunkLines} retrieved chunks detected in this prefix` : undefined,
      });
    }
  },
};
