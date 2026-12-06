import type { ModelPrice as PriceRow } from './prices-types.js';
import table from './prices.json' with { type: 'json' };

export type ModelPrice = PriceRow;

interface PriceTable {
  source: string;
  fetchedAt: string;
  currency: string;
  unit: string;
  models: ModelPrice[];
}

export const DEFAULT_MODEL = 'DeepSeek-V4-Flash';
export const PRICE_SOURCE = (table as PriceTable).source;
export const PRICE_FETCHED_AT = (table as PriceTable).fetchedAt;

let cached: ModelPrice[] | null = null;

export function loadPrices(): ModelPrice[] {
  if (cached) return cached;
  const models = (table as PriceTable).models.filter(
    (m) => typeof m.input === 'number' && typeof m.output === 'number',
  );
  cached = models;
  return models;
}

export function findPrice(model?: string): ModelPrice {
  const models = loadPrices();
  const wanted = (model ?? DEFAULT_MODEL).toLowerCase();
  const exact = models.find((m) => m.id.toLowerCase() === wanted);
  if (exact) return exact;
  const partial = models.find((m) => m.id.toLowerCase().includes(wanted));
  if (partial) return partial;
  const fallback = models.find((m) => m.id === DEFAULT_MODEL) ?? models[0];
  if (!fallback) throw new Error('price table is empty');
  return fallback;
}

export function suggestModels(prefix: string, limit = 5): string[] {
  const q = prefix.toLowerCase();
  return loadPrices()
    .map((m) => m.id)
    .filter((id) => id.toLowerCase().includes(q))
    .slice(0, limit);
}
