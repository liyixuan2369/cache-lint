# Architecture

cache-lint is a single-pass static analyzer. Input is text; output is a score, a list of
findings and a monthly cost estimate. There is no model call, no tokenizer download and no
network access at runtime — the whole pipeline is a few pure functions over strings.

## Directory map

```
src/
├─ cli.ts                  argument parsing, config resolution, exit codes
├─ index.ts                public library API
├─ browser.ts              browser entry: lintText() for web/ (bundled by esbuild)
├─ core/
│  ├─ types.ts             Finding / Rule / Subject / LintInput / LintResult
│  ├─ loader.ts            path|dir|stdin|diff|request-log → LintInput (subjects, series)
│  ├─ normalize.ts         OpenAI / Anthropic / Responses payloads → canonical snapshot
│  ├─ prefix.ts            common-prefix math, line/column lookup, snapshotPrefix()
│  ├─ series.ts            N requests → cache ceiling, consecutive stability, worst pair
│  ├─ analyze.ts           lint(): runs rules, boosts impact, scores, prices
│  ├─ registry.ts          rule registry (registerRule / listRules / getRule)
│  ├─ score.ts             severity weights and grade thresholds
│  └─ tokenize.ts          estimateTokens() and stableStringify()
├─ rules/                  one file per rule, rule-utils.ts, index.ts registration
├─ cost/
│  ├─ prices.json          AI Ping catalogue snapshot: 132 models, CNY per 1M tokens
│  ├─ prices.ts            findPrice() exact → substring → default
│  └─ estimate.ts          estimateCost() + formatCny()
└─ report/
   ├─ terminal.ts          coloured report (zh/en labels)
   ├─ markdown.ts          GFM table for PR comments
   ├─ json.ts              stable machine output
   ├─ badge.ts             offline SVG badge (shields.io-compatible shape)
   └─ index.ts             re-exports
```

Generated and git-ignored: `dist/` (build output), `web/cache-lint.js` (browser bundle).

## Data flow

```
argv + config
     │
     ▼
 cli.ts ──► loader.ts ──► LintInput { target, subjects[], snapshot?, diff?, series? }
                              │
                              ▼
                    analyze.lint()
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
  analyzePrefix()       runRules()            (per rule)
  (only --diff)         ctx.report() ──► Finding[]
        │                     │
        └────────► boostImpact() + filter(minImpact)
                              │
              ┌───────────────┼────────────────┐
              ▼               ▼                ▼
        computeScore()   estimateCost()   summary counts
              │               │                │
              └───────────────┼────────────────┘
                              ▼
                          LintResult
                              │
              ┌───────────────┼──────────────┬──────────────┐
              ▼               ▼              ▼              ▼
          terminal         markdown         json          badge
```

Step by step:

1. **Parse.** `cli.ts` reads flags, then `cache-lint.config.json` (or `--config <file>`).
   Precedence for `model` and `callsPerDay` is CLI flag → field inside the snapshot →
   config file → built-in default (`DeepSeek-V4-Flash`, 1000 calls/day).
2. **Load.** `loader.ts` turns the input into `LintInput`:
   - a JSON object is normalized by `normalize.ts`, so a raw OpenAI/Anthropic request capture
     is accepted, not just the canonical `{system, tools, messages}` shape;
   - a directory walks text files (`.md .txt .ts .js .py .json .yaml .prompt .jinja …`), skips
     `node_modules`, `dist`, `build`, `coverage`, `.git`, caps files at 1 MB and 500 files;
   - `--stdin` and `-` read stdin as one `system` subject;
   - `--diff a.json b.json` loads two snapshots and tags subjects `a:` / `b:`;
   - a `.jsonl` / `.ndjson` file is a **request log**: one normalized request body per line,
     loaded as a series (see step 3b).
   Subjects are the unit rules see: `system`, `tools` (serialized JSON), `messages` or `file`.

3. **Analyze.** `lint()` resolves options, and when `--diff` was used, computes the real shared
   prefix with `analyzePrefix(snapshotPrefix(a), snapshotPrefix(b))`:
   `commonPrefixLength` over the UTF-16 code units, then token estimates for the shared part
   and the whole prefix. `stability = stableTokens / totalTokens`.

3b. **Series (request logs).** For a log with N ≥ 2 requests, `computeSeriesAnalysis` intersects
   the cacheable prefix (`system` + serialized `tools`) of every request: the result is
   `commonChars` / `commonTokens`, the ceiling `commonTokens / maxTokens`, the stability between
   each consecutive pair (median, minimum, worst pair with its divergence line) and a
   per-request stability array. The whole object is attached as `ctx.series` and to
   `LintResult.series`.

4. **Run rules.** Every rule in the registry is called with a `RuleContext`; rules call
   `ctx.report({...})` zero or more times. A throwing rule is converted into an `info` finding
   instead of aborting the run. `rules: { "<id>": "off" | "<severity>" }` in the config is
   applied here — the override is per rule id and can only lower/raise severity or disable.

5. **Boost impact.** A mutation inside the system prompt also invalidates everything that
   follows it in the cacheable prefix, so the finding's `impactTokens` is increased by the
   token count of later cacheable subjects (tools). Findings below `minImpact` are dropped.

6. **Score.** `computeScore` subtracts a fixed penalty **once per rule**, at the rule's highest
   severity: `error 24`, `warn 9`, `info 3`. Ten errors from one rule cost 24 points, not 240.
   Grades: A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, F below — and any `error`-level finding caps the
   grade at C (`capGrade` in `analyze.ts`), because a prefix that provably misses the cache on
   every call must not read as "B, mostly fine". The numeric score is not changed by the cap.

7. **Price.** `wastedTokensPerCall` is the maximum `impactTokens` across findings, capped at the
   size of the cacheable prefix. `estimateCost` turns it into money:
   `tokens / 1e6 × inputPrice × callsPerDay`, daily ×30 for the month. Output tokens are never
   counted — prompt caching only ever discounts input.

8. **Render.** One of four renderers; the exit code is decided last, in `cli.ts`.

## Writing a rule

A rule is a plain object. The engine owns token counting, severity overrides, scoring and
rendering; the rule only has to find something and report it.

```ts
// src/rules/cache-example.ts
import type { Rule } from '../core/types.js';

export const exampleRule: Rule = {
  id: 'cache/example',                    // '<category>/<slug>', lowercase kebab-case
  title: 'Short human title',             // shown in reports
  description: 'One or two sentences for docs/tooling.',
  category: 'cache',                      // 'cache' | 'cost' | 'tooling' | 'safety'
  defaultSeverity: 'warn',                // 'error' | 'warn' | 'info'
  docs: 'rules#cache-example',            // anchor in docs/rules.md
  detect(ctx) {
    for (const subject of ctx.subjects) {
      const lines = subject.text.split('\n');
      let offset = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const match = /YOUR_PATTERN/.exec(line);
        if (!match) {
          offset += line.length + 1;
          continue;
        }
        ctx.report({
          subjectId: subject.id,
          ...(subject.file !== undefined ? { file: subject.file } : {}),
          line: i + 1 + (subject.lineOffset ?? 0),
          column: (match.index ?? 0) + 1,
          message: 'What is wrong, in one sentence.',
          snippet: line.trim().slice(0, 160),
          suggestion: 'What the user should do instead.',
          // tokens from the first volatile byte to the end of the subject:
          impactTokens: ctx.helpers.estimateTokens(subject.text.slice(offset + (match.index ?? 0))),
        });
        offset += line.length + 1;
      }
    }
  },
};
```

Then register it:

```ts
// src/rules/index.ts
import { exampleRule } from './cache-example.js';

export const builtinRules: Rule[] = [
  noTimestampRule,
  // ...
  exampleRule,
];

export { noTimestampRule /* ... */, exampleRule };
```

Rules to keep in mind:

- **Strict TypeScript.** `noUncheckedIndexedAccess` means `lines[i]` is `string | undefined`;
  use `?? ''` or an early `continue`.
- **Report once per location.** Several regexes may match the same line — `break` after the
  first match, as the built-in rules do.
- **`impactTokens` is not a score.** It is "tokens that become uncacheable because of this
  finding", i.e. the token count of the tail. A finding about a long static description is not
  a cache problem; leave `impactTokens` at `0` (omit it). The engine takes the maximum across
  findings as the per-call waste, and caps it at the prefix size.
- **Offsets.** `ctx.subjects` text is already the exact slice the rule scans. For files,
  `subject.lineOffset` carries the offset of the subject inside the file (diff inputs use it).
- **Series.** For a request log, `ctx.series` holds the ceiling and per-pair stability computed
  across every request. A rule that needs N-request awareness reads it the way
  `cache/series-instability` does; check for `undefined` for every other input mode.
- **Severity.** Use `error` when the prefix is provably broken on every call (timestamps,
  random IDs, signed URLs), `warn` for "likely but data-dependent" (unordered containers,
  multiple system messages), `info` for hygiene that does not invalidate the cache.
- **Config overrides.** Nothing to do in the rule: `rules: { "cache/example": "off" }` is
  handled by the engine before `detect()` is called.
- **Tests.** Add `test/unit/rules/<rule>.test.mjs` with at least a hit case and a near-miss
  case. Tests import the **built** artefact, not `src/`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lint } from '../../../dist/index.js';

test('cache/example fires on X', () => {
  const result = lint(
    { target: '<test>', subjects: [{ id: 'system', kind: 'system', text: 'YOUR_PATTERN' }] },
    { rules: { 'cache/example': 'error' } },
  );
  assert.equal(result.findings[0]?.ruleId, 'cache/example');
});
```

Run it with `node --test test/unit/rules/*.test.mjs` (the shell expands the glob) after
`npm run build`.

## Adding a model price

Prices live in `src/cost/prices.json`, a checked-in snapshot of the AI Ping catalogue
(`https://www.aiping.cn/api/v1/models`). The build copies it to `dist/cost/prices.json`
(`scripts/build.mjs` also calls `scripts/copy-assets.mjs`); it is imported with a JSON import
attribute, so no runtime fetch is needed. Each row is:

```json
{
  "id": "DeepSeek-V4-Flash",
  "input": 1,
  "output": 8,
  "ctxMin": 128000,
  "ctxMax": 128000,
  "types": "llm"
}
```

`input` / `output` are **CNY per 1,000,000 tokens**. To add a model:

1. Append the row to `models` (keep the file sorted by id for readable diffs).
2. Update `source` / `fetchedAt` if you refreshed the whole table.
3. `npm run build && node dist/cli.js examples/unstable-agent/agent.json --model <id>` —
   check the report shows the new model and the new input price.
4. `node dist/cli.js --json --model <id> | grep inputPricePerMTok` should match the row.

Lookup order in `findPrice` is: exact id (case-insensitive) → first id containing the query →
`DeepSeek-V4-Flash`. An unknown model never throws; it falls back to the default and the report
prints which model was actually used. If the price is `0` (free tiers, embeddings, rerankers),
the estimate is ¥0 and the finding still shows the token impact.

## Testing and packaging

```bash
npm run build          # node scripts/build.mjs (tsc + prices.json + chmod bin)
npm test               # node scripts/build.mjs && node --test
npm run typecheck      # tsc -p tsconfig.json --noEmit (same options, no output)
npm run demo           # the example agent
npm run verify:pack    # npm pack, install the tarball, run the binary
```

`package.json` publishes `dist/`, `docs/` and `action.yml`; the bin is `./dist/cli.js`. The
`prepublishOnly` hook runs the build, so a stale `dist/` can never reach npm.

## Extension points that are intentionally absent

- **No plugin loader.** Rules are compiled in. A third-party rule set would need either a
  `--rules` module path or dynamic import; that is a post-1.0 decision, because it trades the
  zero-dependency promise for a supply-chain surface.
- **No provider SDKs.** cache-lint consumes JSON snapshots, request logs and text files, not a
  live API. Capture request bodies with your own proxy and lint the capture; nothing needs
  credentials.
- **No tokenizer.** See the FAQ in the README — the estimate is deliberately coarse because the
  question ("is this prefix stable?") does not need exact tokens.

## JSON output contract

`cache-lint --json` prints one object (stable field names, additive changes only within a major
version). CI integrations can rely on:

```jsonc
{
  "tool":    { "name": "cache-lint", "version": "0.1.0" },
  "target":  "/abs/path/agent.json",
  "model":   "DeepSeek-V4-Flash",       // price row actually used
  "callsPerDay": 4000,
  "score":   46,                        // 0-100, one penalty per rule
  "grade":   "D",                       // A/B/C/D/F; capped at C when any error exists
  "findings": [
    {
      "ruleId": "cache/no-timestamp",
      "title": "Timestamp injected into the cacheable prefix",
      "severity": "error",              // error | warn | info
      "message": "…",                   // human sentence (English; the web UI localises it)
      "line": 3, "column": 6,           // 1-based; omitted when the rule has no position
      "subjectId": "system",            // system | tools | messages | a file path
      "snippet": "当前时间：2026-12-06 01:52:33",
      "suggestion": "…",
      "impactTokens": 501               // tokens that stop being cacheable because of this
    }
  ],
  "summary": { "errors": 4, "warnings": 0, "infos": 3, "rulesTriggered": 4, "totalFindings": 7 },
  "prefix":  { /* present only with --diff: stability, stableTokens, totalTokens, divergeLine… */ },
  "series":  {                          // present only for a .jsonl/.ndjson request log
    "requests": 20,                     // usable requests in the log
    "commonChars": 45,                  // UTF-16 chars shared by every request prefix
    "commonTokens": 33,                 // estimateTokens() of those shared chars
    "maxTokens": 272,                   // tokens of the largest request prefix
    "ceiling": 0.1213,                  // commonTokens / maxTokens — hard cap on cache hits
    "medianStability": 0.125,           // median across consecutive pairs, 0..1
    "minStability": 0.1213,             // stability of the worst consecutive pair
    "worstPair": {                      // the pair that diverges earliest
      "index": 10,                      // 0-based request index of the second request
      "stability": 0.1213,
      "divergeLine": 3,                 // 1-based line in the previous request
      "divergeText": "当前时间：2026-12-06 09:19:09"
    },
    "stabilityByRequest": [0.1213, …]   // per request: shared-with-all / its own prefix tokens
  },
  "cost":    { "currency": "CNY", "wastedTokensPerCall": 501, "wastedPerMonth": 60.12, … },
  "generatedAt": "2026-12-06T…Z"
}
```

Three invariants worth knowing:

- `cost.wastedTokensPerCall` is the **maximum** `impactTokens` across findings, not the sum:
  caching breaks at the earliest mutation, so one volatile line accounts for everything after it.
- `impactTokens` for a finding inside the system prompt already includes the token weight of the
  tool schemas that follow it (cache order is `system → tools`).
- `series.ceiling = commonTokens / maxTokens` is the **intersection** across all requests. A
  pairwise stability (the `--diff` number, or `medianStability`) can be much higher than the
  ceiling, especially when the earlier request is short — that is exactly why two snapshots can
  look healthy while real traffic never hits. `cost.wastedTokensPerCall` is at least
  `series.maxTokens − series.commonTokens`, the floor the request-log mode contributes even if
  the per-line rules find nothing.
