import type { RuleContext, Subject, ToolDefinition } from '../core/types.js';

/** One line of a subject, with the offsets rules need to compute impactTokens. */
export interface LineRef {
  /** line text, without the trailing newline */
  text: string;
  /** 0-based line index inside the subject text */
  index: number;
  /** UTF-16 offset of the first character of this line */
  offset: number;
}

/**
 * Walk a subject's text line by line while keeping offsets, so a rule can point at a
 * line and still compute `impactTokens` from the mutation point to the end of the subject.
 */
export function* iterateLines(text: string): Generator<LineRef> {
  let offset = 0;
  let index = 0;
  for (;;) {
    const newline = text.indexOf('\n', offset);
    if (newline === -1) {
      yield { text: text.slice(offset), index, offset };
      return;
    }
    yield { text: text.slice(offset, newline), index, offset };
    offset = newline + 1;
    index += 1;
  }
}

/** 1-based line number inside the file a subject came from. */
export function formatLine(subject: Subject, lineIndex: number): number {
  return lineIndex + 1 + (subject.lineOffset ?? 0);
}

/** impactTokens per SPEC.md: tokens from `offset` to the end of the subject. */
export function impactTokensFrom(ctx: RuleContext, subject: Subject, offset: number): number {
  return ctx.helpers.estimateTokens(subject.text.slice(offset));
}

export function snippetOf(text: string, max = 160): string {
  return text.trim().slice(0, max);
}

export function subjectDetail(subject: Subject): string {
  // Synthetic subjects use their kind as the id ("system", "tools"): do not repeat it.
  return subject.kind === subject.id ? subject.id : `${subject.kind} · ${subject.id}`;
}

/** Spread-friendly `file` field: only present when the subject came from a real file. */
export function fileField(subject: Subject): { file?: string } {
  return subject.file !== undefined ? { file: subject.file } : {};
}

const CODE_FILE = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|py|go|rs|java|kt|kts|rb|php|cs|swift|scala|sh|bash)$/i;

/** True for source-code files; markdown/json prompt files in directory mode stay `file` too. */
export function isCodeSubject(subject: Subject): boolean {
  return subject.kind === 'file' && CODE_FILE.test(subject.file ?? subject.id);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export interface CollectedTools {
  tools: ToolDefinition[];
  subject?: Subject;
}

/** Tools from the serialized `tools` subject, falling back to the parsed snapshot. */
export function collectTools(ctx: RuleContext): CollectedTools {
  const subject = ctx.subjects.find((s) => s.kind === 'tools');
  if (subject !== undefined) {
    const parsed = parseToolArray(subject.text);
    if (parsed.length > 0) return { tools: parsed, subject };
  }
  const snapshotTools = ctx.snapshot?.tools;
  const fromSnapshot = Array.isArray(snapshotTools) ? snapshotTools.filter(isRecord) : [];
  if (fromSnapshot.length === 0) {
    return subject !== undefined ? { tools: [], subject } : { tools: [] };
  }
  return subject !== undefined ? { tools: fromSnapshot, subject } : { tools: fromSnapshot };
}

function parseToolArray(text: string): ToolDefinition[] {
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
}

/** 1-based line/column of a tool name inside the serialized tools subject. */
export function toolNamePosition(
  ctx: RuleContext,
  subject: Subject,
  name: string,
): { line: number; column: number } | undefined {
  const needle = `"name": ${JSON.stringify(name)}`;
  const index = subject.text.indexOf(needle);
  if (index === -1) return undefined;
  const position = ctx.helpers.lineColAt(subject.text, index);
  return { line: position.line + (subject.lineOffset ?? 0), column: position.column };
}

/** Per-line flags: is this line inside a ``` / ~~~ fenced code block? */
export function codeFenceMask(text: string): boolean[] {
  const lines = text.split('\n');
  const mask: boolean[] = new Array<boolean>(lines.length).fill(false);
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      mask[i] = true;
      continue;
    }
    mask[i] = inFence;
  }
  return mask;
}

/** True when the character at `index` sits inside an inline `code span`. */
export function isInlineCodeAt(line: string, index: number): boolean {
  let ticks = 0;
  for (let i = 0; i < index && i < line.length; i += 1) {
    if (line.charCodeAt(i) === 96) ticks += 1;
  }
  return ticks % 2 === 1;
}

/** True when the match is introduced by a quote or backtick (a quoted example). */
export function isQuotedAt(line: string, index: number): boolean {
  let i = index - 1;
  while (i >= 0 && (line[i] === ' ' || line[i] === '\t')) i -= 1;
  if (i < 0) return false;
  const char = line[i];
  return char === '"' || char === "'" || char === '`';
}

const EXAMPLE_WORDING = /(?:\be\.g\.|for example|for instance|such as|example:|incorrect:|correct:)/i;

/**
 * Documentation context: a literal found here is an example of the format, not a live
 * value. Tool schemas often embed sample timestamps in `"description"` strings, and
 * leaked prompt dumps wrap examples in fenced blocks or inline code.
 */
export function isDocumentationContext(line: string, index: number, fenced: boolean): boolean {
  if (fenced) return true;
  if (EXAMPLE_WORDING.test(line)) return true;
  if (/"description"\s*:/.test(line)) return true;
  if (isQuotedAt(line, index)) return true;
  return isInlineCodeAt(line, index);
}
