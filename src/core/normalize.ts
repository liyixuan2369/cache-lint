import type { AgentSnapshot, Message, ToolDefinition } from './types.js';

/**
 * Different providers describe the same thing differently. cache-lint should accept a
 * request payload captured straight from the wire:
 *
 *   OpenAI / AI Ping / DeepSeek / Qwen : { model, messages[], tools[{type:'function',function:{...}}] }
 *   Anthropic                          : { model, system, messages[], tools[{name,description,input_schema}] }
 *   OpenAI Responses                   : { model, instructions, input }
 *   cache-lint snapshot                : { system, tools[], messages[], callsPerDay }
 *
 * `normalizeSnapshot` returns the canonical snapshot, or undefined when the object does
 * not look like any of them.
 */
export function normalizeSnapshot(value: unknown): AgentSnapshot | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const obj = value as Record<string, unknown>;

  const messages = normalizeMessages(obj.messages ?? obj.input);
  const system =
    textOf(obj.system) ??
    textOf(obj.instructions) ??
    firstSystemMessage(messages) ??
    textOf(obj.prompt);

  const tools = normalizeTools(obj.tools ?? obj.functions);

  const model = typeof obj.model === 'string' ? obj.model : undefined;
  const callsPerDay = typeof obj.callsPerDay === 'number' ? obj.callsPerDay : undefined;

  const isSnapshot = system !== undefined || tools !== undefined || messages !== undefined;
  if (!isSnapshot) return undefined;

  const snapshot: AgentSnapshot = {};
  if (model) snapshot.model = model;
  if (system) snapshot.system = system;
  if (tools) snapshot.tools = tools;
  if (messages) snapshot.messages = messages;
  if (callsPerDay !== undefined) snapshot.callsPerDay = callsPerDay;
  // keep the original name when the payload carries one
  if (typeof obj.name === 'string') snapshot.name = obj.name;
  return snapshot;
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const parts = value
      .map((block) => {
        if (typeof block === 'string') return block;
        if (block && typeof block === 'object') {
          const b = block as Record<string, unknown>;
          if (typeof b.text === 'string') return b.text;
          if (typeof b.content === 'string') return b.content;
        }
        return '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join('\n') : undefined;
  }
  if (value && typeof value === 'object') {
    const b = value as Record<string, unknown>;
    if (typeof b.text === 'string') return b.text;
  }
  return undefined;
}

function normalizeMessages(value: unknown): Message[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: Message[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const role = typeof m.role === 'string' ? m.role : undefined;
    if (!role) continue;
    const content = textOf(m.content) ?? textOf(m.text) ?? '';
    out.push({ role, content });
  }
  return out.length > 0 ? out : undefined;
}

function firstSystemMessage(messages: Message[] | undefined): string | undefined {
  const system = messages?.filter((m) => m.role === 'system' || m.role === 'developer');
  if (!system || system.length === 0) return undefined;
  return system.map((m) => m.content).join('\n');
}

function normalizeTools(value: unknown): ToolDefinition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: ToolDefinition[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    // OpenAI: { type: 'function', function: { name, description, parameters } }
    if (t.function && typeof t.function === 'object') {
      const fn = t.function as Record<string, unknown>;
      out.push({
        name: fn.name,
        description: fn.description ?? '',
        parameters: fn.parameters ?? {},
      });
      continue;
    }
    // Anthropic: { name, description, input_schema }
    if (typeof t.name === 'string' && (t.input_schema || t.parameters || t.description)) {
      out.push({
        name: t.name,
        description: t.description ?? '',
        parameters: t.input_schema ?? t.parameters ?? {},
      });
      continue;
    }
    // already cache-lint shaped
    if (typeof t.name === 'string') {
      out.push(t);
    }
  }
  return out.length > 0 ? out : undefined;
}

/** Serialise a snapshot back to the canonical JSON used by the CLI. */
export function snapshotToJson(snapshot: AgentSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}
