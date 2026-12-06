import type { Rule } from './types.js';

const registry = new Map<string, Rule>();

export function registerRule(rule: Rule): void {
  if (registry.has(rule.id)) throw new Error(`duplicate rule id: ${rule.id}`);
  registry.set(rule.id, rule);
}

export function getRule(id: string): Rule | undefined {
  return registry.get(id);
}

export function listRules(): Rule[] {
  return [...registry.values()];
}

export function clearRegistry(): void {
  registry.clear();
}
