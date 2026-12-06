import {
  builtinRules,
  estimateTokens,
  lineColAt,
  lint,
} from '../../../dist/index.js';

/**
 * Run one rule in isolation against hand-built subjects.
 *
 * This mirrors the RuleContext the engine builds (see src/core/analyze.ts) but skips the
 * finding pipeline, so impactTokens stays exactly what the rule reported.
 */
export function runRule(ruleId, subjects, extra = {}) {
  const rule = builtinRules.find((candidate) => candidate.id === ruleId);
  if (!rule) throw new Error(`rule is not registered: ${ruleId}`);
  const findings = [];
  const input = {
    target: '<test>',
    subjects,
    ...(extra.snapshot !== undefined ? { snapshot: extra.snapshot } : {}),
  };
  const ctx = {
    input,
    subjects,
    ...(extra.snapshot !== undefined ? { snapshot: extra.snapshot } : {}),
    ...(extra.prefix !== undefined ? { prefix: extra.prefix } : {}),
    options: {
      model: 'DeepSeek-V4-Flash',
      callsPerDay: 1000,
      minImpact: 0,
      locale: 'en',
      rules: { ...(extra.rules ?? {}) },
    },
    helpers: {
      estimateTokens,
      lineColAt,
      allText: () => subjects.map((entry) => entry.text).join('\n'),
      subjectText: (kind) =>
        subjects
          .filter((entry) => entry.kind === kind)
          .map((entry) => entry.text)
          .join('\n'),
    },
    report: (payload) => {
      findings.push({
        ...payload,
        ruleId: rule.id,
        title: payload.title ?? rule.title,
        severity: payload.severity ?? rule.defaultSeverity,
      });
    },
  };
  rule.detect(ctx);
  return findings;
}

export function subject(kind, text, extra = {}) {
  return { id: extra.id ?? kind, kind, text, ...extra };
}

/** Full engine run, for end-to-end assertions on findings and scores. */
export function runLint(subjects, extra = {}) {
  const input = {
    target: '<test>',
    subjects,
    ...(extra.snapshot !== undefined ? { snapshot: extra.snapshot } : {}),
  };
  return lint(input, extra.options ?? {});
}
