import type { CostEstimate } from '../core/types.js';
import { findPrice } from './prices.js';

export interface CostInput {
  model?: string;
  callsPerDay: number;
  wastedTokensPerCall: number;
}

/**
 * Turn "tokens lost to cache misses" into money.
 *
 * Only input tokens are counted: prompt caching discounts input, never output.
 * The price table stores CNY per 1M input tokens.
 */
export function estimateCost(input: CostInput): CostEstimate {
  const price = findPrice(input.model);
  const perCall = (input.wastedTokensPerCall / 1_000_000) * price.input;
  const perDay = perCall * input.callsPerDay;
  return {
    currency: 'CNY',
    model: price.id,
    inputPricePerMTok: price.input,
    callsPerDay: input.callsPerDay,
    wastedTokensPerCall: input.wastedTokensPerCall,
    wastedPerCall: round(perCall, 6),
    wastedPerDay: round(perDay, 4),
    wastedPerMonth: round(perDay * 30, 2),
  };
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatCny(value: number): string {
  if (value >= 1000) return `¥${(value / 1000).toFixed(1)}k`;
  if (value >= 1) return `¥${value.toFixed(2)}`;
  if (value >= 0.01) return `¥${value.toFixed(3)}`;
  return `¥${value.toFixed(4)}`;
}
