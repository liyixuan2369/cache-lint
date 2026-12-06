import type { Rule } from '../core/types.js';
import { registerRule } from '../core/registry.js';
import { noTimestampRule } from './cache-no-timestamp.js';
import { noRandomIdRule } from './cache-no-random-id.js';
import { toolOrderRule } from './cache-tool-order.js';
import { prefixDriftRule } from './cache-prefix-drift.js';
import { retrievalInPrefixRule } from './cache-retrieval-in-prefix.js';
import { seriesInstabilityRule } from './cache-series-instability.js';
import { dynamicContextRule } from './cache-dynamic-context.js';
import { unstableIterationRule } from './cache-unstable-iteration.js';
import { multiSystemMessageRule } from './cache-multi-system-message.js';
import { signedUrlRule } from './cache-signed-url.js';
import { hugePrefixRule } from './cost-huge-prefix.js';
import { schemaQualityRule } from './tooling-schema-quality.js';

export const builtinRules: Rule[] = [
  noTimestampRule,
  noRandomIdRule,
  toolOrderRule,
  prefixDriftRule,
  retrievalInPrefixRule,
  seriesInstabilityRule,
  dynamicContextRule,
  unstableIterationRule,
  multiSystemMessageRule,
  signedUrlRule,
  hugePrefixRule,
  schemaQualityRule,
];

let registered = false;
export function registerBuiltinRules(): void {
  if (registered) return;
  for (const rule of builtinRules) registerRule(rule);
  registered = true;
}

registerBuiltinRules();

export {
  noTimestampRule,
  noRandomIdRule,
  toolOrderRule,
  prefixDriftRule,
  retrievalInPrefixRule,
  seriesInstabilityRule,
  dynamicContextRule,
  unstableIterationRule,
  multiSystemMessageRule,
  signedUrlRule,
  hugePrefixRule,
  schemaQualityRule,
};
