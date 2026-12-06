import type { Rule, ToolDefinition } from '../core/types.js';

export const toolOrderRule: Rule = {
  id: 'cache/tool-order',
  title: 'Tool definitions may reorder between calls',
  description:
    'Tool definitions are part of the cacheable prefix. If they are built from an unordered source (Map/Set/Object.keys) or contain duplicates, the serialized prefix can change order and invalidate the cache.',
  category: 'cache',
  defaultSeverity: 'warn',
  docs: 'rules#cache-tool-order',
  detect(ctx) {
    const toolsSubject = ctx.subjects.find((s) => s.id.includes('tools') || s.kind === 'tools');
    if (toolsSubject) {
      let tools: ToolDefinition[] = [];
      try {
        const parsed: unknown = JSON.parse(toolsSubject.text);
        if (Array.isArray(parsed)) tools = parsed as ToolDefinition[];
      } catch {
        tools = [];
      }
      if (tools.length >= 2) {
        const names = tools.map((t) => String((t as Record<string, unknown>).name ?? '')).filter(Boolean);
        const seen = new Set<string>();
        const dups = new Set<string>();
        for (const name of names) {
          if (seen.has(name)) dups.add(name);
          seen.add(name);
        }
        if (dups.size > 0) {
          ctx.report({
            subjectId: toolsSubject.id,
            message: `Duplicate tool names: ${[...dups].join(', ')} — the model cannot tell them apart and the prefix is ambiguous.`,
            severity: 'error',
            suggestion: 'Give every tool a unique name; duplicates also change ordering behaviour across providers.',
          });
        }
        const unsorted = names.some((name, i) => i > 0 && name < (names[i - 1] ?? ''));
        if (unsorted) {
          ctx.report({
            subjectId: toolsSubject.id,
            message: 'Tool definitions are not in a stable (sorted) order.',
            severity: 'info',
            detail: 'Stable order is not required, but emitting them in a deterministic order makes diffs and cache behaviour easier to reason about.',
            suggestion: 'Serialise tools from a fixed array instead of an unordered container — object-key order or Map iteration can change between runs.',
          });
        }
      }
    }

    // Code-level: building the tool list from an unordered container.
    const UNORDERED = /\bObject\.(keys|values|entries)\s*\(|\bnew\s+(Map|Set)\s*\(/;
    const TOOLS_HINT = /\btools?\b|function_?definitions|toolDefs|available_?tools/i;
    for (const subject of ctx.subjects) {
      if (subject.kind !== 'file') continue;
      const lines = subject.text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (!UNORDERED.test(line)) continue;
        const window = lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 3)).join('\n');
        if (!TOOLS_HINT.test(window)) continue;
        ctx.report({
          subjectId: subject.id,
          ...(subject.file !== undefined ? { file: subject.file } : {}),
          line: i + 1,
          message: 'Tool list appears to be derived from an unordered container; the serialized prefix can change between runs.',
          snippet: line.trim().slice(0, 160),
          suggestion: 'Sort by tool name (or emit from a fixed array) before serializing.',
          impactTokens: 0,
        });
      }
    }
  },
};
