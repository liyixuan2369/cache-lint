import { lint } from './core/analyze.js';
import { renderMarkdown } from './report/markdown.js';
import type { LintInput, LintOptions, LintResult, Subject, ToolDefinition } from './core/types.js';

export interface BrowserLintInput {
  system?: string;
  toolsText?: string;
  callsPerDay?: number;
  model?: string;
}

/** Lint pasted text entirely in the browser (no network, no upload). */
export function lintText(input: BrowserLintInput, options: LintOptions = {}): LintResult {
  // Cache order matters: system prompt first, tool schemas second. Keep it explicit.
  const subjects: Subject[] = [];
  let tools: ToolDefinition[] | undefined;
  const system = input.system ?? '';
  if (system.length > 0) subjects.push({ id: 'system', kind: 'system', text: system });
  const toolsText = (input.toolsText ?? '').trim();
  if (toolsText.length > 0) {
    const parsed: unknown = JSON.parse(toolsText);
    if (!Array.isArray(parsed)) throw new Error('tools must be a JSON array');
    tools = parsed as ToolDefinition[];
    subjects.push({ id: 'tools', kind: 'tools', text: JSON.stringify(tools, null, 2) });
  }
  const lintInput: LintInput = {
    target: '<browser>',
    subjects,
    snapshot: {
      system,
      ...(tools ? { tools } : {}),
      ...(input.callsPerDay !== undefined ? { callsPerDay: input.callsPerDay } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
    },
  };
  return lint(lintInput, options);
}

const api = { lintText, renderMarkdown };
declare global {
  // eslint-disable-next-line no-var
  var CacheLint: typeof api;
}
globalThis.CacheLint = api;

export default api;
