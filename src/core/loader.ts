import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { AgentSnapshot, LintInput, Subject, ToolDefinition } from './types.js';
import { normalizeSnapshot } from './normalize.js';

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.json',
  '.jsonc',
  '.yaml',
  '.yml',
  '.toml',
  '.prompt',
  '.jinja',
  '.j2',
  '.go',
  '.rs',
  '.java',
]);

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
]);

const MAX_FILE_BYTES = 1_000_000;
const MAX_FILES = 500;

export function isAgentSnapshot(value: unknown): value is AgentSnapshot {
  return normalizeSnapshot(value) !== undefined;
}

export function readJsonSnapshot(path: string): AgentSnapshot | undefined {
  try {
    const raw = readFileSync(path, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    return normalizeSnapshot(parsed);
  } catch {
    return undefined;
  }
}

export function subjectsFromSnapshot(snapshot: AgentSnapshot, prefix = ''): Subject[] {
  const subjects: Subject[] = [];
  if (typeof snapshot.system === 'string' && snapshot.system.length > 0) {
    subjects.push({ id: `${prefix}system`, kind: 'system', text: snapshot.system });
  }
  if (Array.isArray(snapshot.tools) && snapshot.tools.length > 0) {
    subjects.push({
      id: `${prefix}tools`,
      kind: 'tools',
      text: JSON.stringify(snapshot.tools as ToolDefinition[], null, 2),
    });
  }
  if (Array.isArray(snapshot.messages) && snapshot.messages.length > 0) {
    const text = snapshot.messages
      .map((m) => `[${String(m.role)}] ${String(m.content)}`)
      .join('\n');
    subjects.push({ id: `${prefix}messages`, kind: 'messages', text });
  }
  return subjects;
}

export function loadSnapshot(path: string): AgentSnapshot {
  const snapshot = readJsonSnapshot(path);
  if (!snapshot) {
    throw new Error(
      `not an agent snapshot: ${path}\n` +
        'Expected a JSON object with at least one of: "system" (string), "tools" (array), "messages" (array).',
    );
  }
  return snapshot;
}

export function loadInput(target: string, cwd = process.cwd()): LintInput {
  const full = resolve(cwd, target);
  const stat = statSync(full);

  if (stat.isDirectory()) {
    const subjects: Subject[] = [];
    for (const file of walk(full)) {
      const content = readFileSync(file, 'utf8');
      const rel = file.slice(full.length + 1);
      subjects.push({
        id: rel,
        kind: 'file',
        text: content,
        file: rel,
      });
    }
    return { target: full, subjects };
  }

  const raw = readFileSync(full, 'utf8');
  const snapshot = readJsonSnapshot(full);
  if (snapshot) {
    return { target: full, subjects: subjectsFromSnapshot(snapshot), snapshot };
  }

  const ext = extname(full).toLowerCase();
  const kind: Subject['kind'] = TEXT_EXTENSIONS.has(ext) ? 'system' : 'file';
  return { target: full, subjects: [{ id: full.split('/').pop() ?? full, kind, text: raw, file: full }] };
}

export function isSeriesPath(path: string): boolean {
  return /\.(jsonl|ndjson)$/i.test(path);
}

/** A `.json` file holding an array of request payloads is also a series. */
export function looksLikeJsonArray(path: string): boolean {
  if (!/\.json$/i.test(path)) return false;
  try {
    const head = readFileSync(path, 'utf8').trimStart();
    return head.startsWith('[');
  } catch {
    return false;
  }
}

/** Load a request log: one JSON payload per line, or a JSON array of payloads. */
export function loadSeries(path: string): AgentSnapshot[] {
  const raw = readFileSync(path, 'utf8');
  const snapshots: AgentSnapshot[] = [];
  if (isSeriesPath(path)) {
    const lines = raw.split('\n');
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.length === 0) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new Error(`line ${index + 1} of ${path} is not valid JSON`);
      }
      const snapshot = normalizeSnapshot(parsed);
      if (snapshot) snapshots.push(snapshot);
    });
  } else {
    const parsed: unknown = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      const snapshot = normalizeSnapshot(item);
      if (snapshot) snapshots.push(snapshot);
    }
  }
  if (snapshots.length === 0) {
    throw new Error(`no request payloads found in ${path} (expected JSONL or a JSON array)`);
  }
  return snapshots;
}

export function loadSeriesInput(path: string): LintInput {
  const series = loadSeries(path);
  const first = series[0];
  if (!first) throw new Error(`no request payloads found in ${path}`);
  return {
    target: path,
    subjects: subjectsFromSnapshot(first),
    snapshot: first,
    series,
  };
}

export function loadDiffInput(aPath: string, bPath: string): LintInput {
  const a = loadSnapshot(aPath);
  const b = loadSnapshot(bPath);
  return {
    target: `${aPath} ↔ ${bPath}`,
    subjects: subjectsFromSnapshot(a, 'a:'),
    snapshot: a,
    diff: { a, b },
  };
}

function* walk(dir: string): Generator<string> {
  let count = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    let entries: string[];
    try {
      entries = readdirSync(current);
    } catch {
      continue;
    }
    for (const entry of entries.sort()) {
      const full = join(current, entry);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(entry)) continue;
        stack.push(full);
      } else if (st.isFile() && st.size <= MAX_FILE_BYTES) {
        if (!TEXT_EXTENSIONS.has(extname(full).toLowerCase())) continue;
        yield full;
        if (++count >= MAX_FILES) return;
      }
    }
  }
}

export function readStdinSync(): string {
  return readFileSync(0, 'utf8');
}
