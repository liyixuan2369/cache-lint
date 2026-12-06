import type { Rule, Subject } from '../core/types.js';

/** Above this many cacheable tokens, prompt caching is the dominant cost lever. */
const HUGE_PREFIX_TOKENS = 8000;

export const hugePrefixRule: Rule = {
  id: 'cost/huge-prefix',
  title: 'Very large cacheable prefix',
  description:
    'A prefix of thousands of tokens benefits most from prompt caching — and suffers most when a single volatile field invalidates it, because the whole expensive prefix is re-billed at full input price.',
  category: 'cost',
  defaultSeverity: 'info',
  docs: 'rules#cost-huge-prefix',
  detect(ctx) {
    let tokens = 0;
    let anchor: Subject | undefined;
    for (const subject of ctx.subjects) {
      if (subject.kind !== 'system' && subject.kind !== 'tools') continue;
      tokens += ctx.helpers.estimateTokens(subject.text);
      if (anchor === undefined) anchor = subject;
    }
    if (tokens <= HUGE_PREFIX_TOKENS) return;
    ctx.report({
      ...(anchor !== undefined ? { subjectId: anchor.id } : {}),
      message: `The cacheable prefix is ~${tokens} tokens — caching pays off most at this size, but one unstable field re-bills the whole expensive prefix at full price.`,
      impactTokens: 0,
      suggestion:
        'Keep the prefix byte-stable (no timestamps, ids or freshly signed URLs) and run --diff between two real requests to confirm the stable part. Trim or move static documents to retrieval if the prefix keeps growing.',
      detail: `threshold: ${HUGE_PREFIX_TOKENS} tokens`,
    });
  },
};
