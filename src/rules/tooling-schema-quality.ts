import type { Rule } from '../core/types.js';
import {
  collectTools,
  isRecord,
  subjectDetail,
  toolNamePosition,
} from './rule-utils.js';

/**
 * Effective description length, where CJK characters count double: 10 is about "half a
 * sentence", i.e. enough for an English phrase or ~5 meaningful Chinese characters. That
 * keeps idiomatic Chinese descriptions such as "创建退款单" out of the report while still
 * catching placeholder descriptions such as "查询" or "TODO".
 */
const MIN_EFFECTIVE_LENGTH = 10;
const MAX_UNDOCUMENTED_LISTED = 4;

export const schemaQualityRule: Rule = {
  id: 'tooling/schema-quality',
  title: 'Tool schema quality issues',
  description:
    'Thin or undocumented tool definitions make the model guess which tool to call. This does not change cache behaviour, so it never carries impactTokens; it is reported as an info-level maintainability signal.',
  category: 'tooling',
  defaultSeverity: 'info',
  docs: 'rules#tooling-schema-quality',
  detect(ctx) {
    const { tools, subject } = collectTools(ctx);
    for (let index = 0; index < tools.length; index += 1) {
      const tool = tools[index];
      if (tool === undefined) continue;
      const rawName = tool['name'];
      const name =
        typeof rawName === 'string' && rawName.trim().length > 0 ? rawName.trim() : `<tool #${index + 1}>`;
      const issues: string[] = [];

      const rawDescription = tool['description'];
      const description = typeof rawDescription === 'string' ? rawDescription.trim() : '';
      if (description.length === 0) {
        issues.push('missing description');
      } else {
        const effective = effectiveDescriptionLength(description);
        if (effective < MIN_EFFECTIVE_LENGTH) {
          issues.push(`description is too short (${description.length} chars / ${effective} effective)`);
        }
      }

      const parameters = tool['parameters'];
      if (parameters !== undefined && parameters !== null) {
        if (!isRecord(parameters)) {
          const actual = Array.isArray(parameters) ? 'an array' : `a ${typeof parameters}`;
          issues.push(`"parameters" is ${actual}, expected an object`);
        } else {
          const declaredType = parameters['type'];
          if (typeof declaredType === 'string' && declaredType !== 'object') {
            issues.push(`"parameters.type" is "${declaredType}", expected "object"`);
          }
          const rawProperties = parameters['properties'];
          const properties = isRecord(rawProperties) ? rawProperties : {};
          const propertyNames = Object.getOwnPropertyNames(properties);
          const required = parameters['required'];
          if (Array.isArray(required) && required.length === 0 && propertyNames.length >= 3) {
            issues.push(`"required" is empty while ${propertyNames.length} parameters are declared`);
          }
          const undocumented: string[] = [];
          for (const propertyName of propertyNames) {
            const schema = properties[propertyName];
            const parameterDescription = isRecord(schema) ? schema['description'] : undefined;
            if (typeof parameterDescription !== 'string' || parameterDescription.trim().length === 0) {
              undocumented.push(propertyName);
            }
          }
          if (undocumented.length > 0) {
            const shown = undocumented.slice(0, MAX_UNDOCUMENTED_LISTED).join(', ');
            const extra = undocumented.length - MAX_UNDOCUMENTED_LISTED;
            const suffix = extra > 0 ? `, +${extra} more` : '';
            issues.push(`${undocumented.length} parameter(s) without a description (${shown}${suffix})`);
          }
        }
      }

      if (issues.length === 0) continue;
      const position = subject !== undefined ? toolNamePosition(ctx, subject, name) : undefined;
      ctx.report({
        ...(subject !== undefined ? { subjectId: subject.id } : {}),
        ...(position !== undefined ? { line: position.line, column: position.column } : {}),
        message: `Tool "${name}" schema: ${issues.join('; ')}.`,
        suggestion:
          'Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema — the model selects tools from this text alone.',
        detail: subject !== undefined ? subjectDetail(subject) : undefined,
      });
    }
  },
};

/** CJK characters carry more meaning per character, so they count double. */
function effectiveDescriptionLength(text: string): number {
  let length = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const isCjk =
      (code >= 0x2e80 && code <= 0x9fff) || // CJK radicals, kana, CJK unified ideographs
      (code >= 0xac00 && code <= 0xd7af) || // hangul
      (code >= 0xf900 && code <= 0xfaff) || // CJK compatibility ideographs
      (code >= 0xff00 && code <= 0xffef); // fullwidth forms
    length += isCjk ? 2 : 1;
  }
  return length;
}
