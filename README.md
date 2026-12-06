# cache-lint

**Find the lines in your prompt prefix that change on every call — and what they cost per month.**

English · [简体中文](./README.zh-CN.md) · [Rules](./docs/rules.md) · [Quickstart](./docs/quickstart.md)

LLM providers cache a prompt prefix only when it is **byte-for-byte identical from the first
token** (OpenAI, Anthropic, DeepSeek, Qwen and Kimi all work this way). Insert
`Current time: 2026-12-06 01:52:33` on line 3 and everything after it is re-billed at full input
price on every call. The invoice does not show this as a line item; input usage just quietly
goes up.

cache-lint is a zero-dependency Node CLI that reads the cacheable part of a request and tells
you **which line** breaks the cache, **how many tokens** are re-billed because of it, and **how
much that costs per month** at your call volume. No model call, no API key, no upload. With a
request log it also computes the **cache ceiling** for that real traffic.

**Live demo**: https://liyixuan2369.github.io/cache-lint/ — runs entirely in your browser, nothing is uploaded.

## 30-second demo

```bash
npx cache-lint examples/unstable-agent/agent.json
```

<!-- auto:unstable:start -->
```

cache-lint v0.1.0  ·  /home/user/cache-lint/examples/unstable-agent/agent.json
────────────────────────────────────────────────────────────────
  评分  46/100   █████████░░░░░░░░░░░   D
  4 error · 0 warn · 3 info · 4 rules

  问题 (7)

  ✖ Timestamp injected into the cacheable prefix [cache/no-timestamp]
    system:3:6
    ISO datetime literal found in the prefix — it changes between calls and breaks the cache.
    > 当前时间：2026-12-06 01:52:33
    ≈ 501 tokens/call at risk
    → Move volatile values out of the cached prefix: put the clock after the stable part, or send it in a user message / tool result instead of the system prompt.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    system:4:7
    Volatile value {{session_id}} in the cacheable prefix — it is per-request state, so the cached prefix never hits.
    > 会话 ID：{{session_id}}
    ≈ 496 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    system:5:7
    Volatile value {{request_id}} in the cacheable prefix — it is per-request state, so the cached prefix never hits.
    > 请求 ID：{{request_id}}
    ≈ 488 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    system:6:16
    2 volatile values in the prefix: alice@example.com, tenant_7f3a9c — they change per request, so the cached prefix never hits.
    > 用户：Alice Chen <alice@example.com>，租户：tenant_7f3a9c
    ≈ 481 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ℹ Tool definitions may reorder between calls [cache/tool-order]
    tools
    Tool definitions are not in a stable (sorted) order.
    → Serialise tools from a fixed array instead of an unordered container — object-key order or Map iteration can change between runs.

  ℹ Tool schema quality issues [tooling/schema-quality]
    tools:3:5
    Tool "search_orders" schema: "required" is empty while 3 parameters are declared.
    → Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema — the model selects tools from this text alone.

  ℹ Tool schema quality issues [tooling/schema-quality]
    tools:41:5
    Tool "create_refund" schema: 3 parameter(s) without a description (order_no, amount, reason).
    → Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema — the model selects tools from this text alone.

────────────────────────────────────────────────────────────────
  预估浪费  ¥60.12 / 每月  · 每天 ¥2.00  · 每次 ¥0.0005
  501 每次调用被重复计费的 token × 日均调用 4000 × 模型 DeepSeek-V4-Flash (¥1/M input)

  下一步
  · cache-lint /home/user/cache-lint/examples/unstable-agent/agent.json --markdown   # paste into a PR
  · cache-lint /home/user/cache-lint/examples/unstable-agent/agent.json --badge cache-lint.svg
  · docs/rules.md  # every rule explained
```
<!-- auto:unstable:end -->

Three numbers to read: **501 tokens/call** re-billed from the timestamp to the end of the
prompt, **¥60.12/month** at 4,000 calls/day on DeepSeek-V4-Flash (¥1 per 1M input tokens), and
**46/100 (D)** for the whole prefix. Move the clock into the user turn and the score goes back
to 100 while the amount drops to zero:

```bash
node dist/cli.js examples/stable-agent/agent.json
```

<!-- auto:stable:start -->
```

cache-lint v0.1.0  ·  /home/user/cache-lint/examples/stable-agent/agent.json
────────────────────────────────────────────────────────────────
  评分 100/100   ████████████████████   A
  0 error · 0 warn · 0 info · 0 rules

  ✓ 没有发现问题 —— 你的前缀对缓存友好。
```
<!-- auto:stable:end -->

## A real-world spot check

To avoid hand-waving, we ran the linter over a public archive of agent system prompts. This is a
**static scan** — does the prompt text contain something that changes per request — not a
measured cache-hit rate. Reproduce it with `node scripts/bench-corpus.mjs <corpus-dir>`:

- the archive holds 2,184 files (1,850 `.md` / 132 `.txt` / 139 `.yaml` / 58 `.json` / 5 `.xml`);
  this run scanned the **1,982** `.md` + `.txt` files;
- **464** were classified as system-prompt text (the other 1,518 are docs and were scanned in
  file mode);
- **183 (39.4%)** hit at least one rule, **137 (29.5%)** contain a cache-breaking pattern —
  roughly three in ten; the remaining seven in ten do not;
- inside the hit files, **52.3%** of prompt tokens sit in a "re-billed every call" position;
  the median system prompt is **1,590** tokens;
- by rule (occurrences): `cache/no-timestamp` 156, `cost/huge-prefix` 106,
  `cache/dynamic-context` 93, `cache/retrieval-in-prefix` 35, `cache/no-random-id` 25,
  `cache/tool-order` 4 (`cache/series-instability` only applies to request logs, so it is not
  part of the single-file scan);
- cross-check on the full corpus: 244 files (12.3%) have any finding, 179 (9.0%) have an error.

Two caveats: 464 is a heuristic classification of the 1,982 text files, and archived prompts
contain historical dates that a static scan deliberately treats as potential churn.

## Why the cache misses

```
 request A:  [ system prompt (stable) ][ tools (stable) ][ user message ]
                     └──────── cacheable prefix ────────┘

 request B:  [ system ... │ line 3 changed ][ tools ][ user message ]
                          ↑
             the cache key is the byte-identical prefix — from here on,
             B has to pay full price for every remaining input token.
```

Measured on two real requests, `--diff` shows what a heuristic can only guess:

```bash
node dist/cli.js --diff examples/diff/before.json examples/diff/after.json
```

<!-- auto:diff:start -->
```

cache-lint v0.1.0  ·  /home/user/cache-lint/examples/diff/before.json ↔ /home/user/cache-lint/examples/diff/after.json
────────────────────────────────────────────────────────────────
  评分  22/100   ████░░░░░░░░░░░░░░░░   F
  5 error · 0 warn · 3 info · 5 rules

  前缀稳定性  6%  (34/531 tokens; 分歧出现在第 3)
    ↳ 当前时间：2026-12-06 01:52:33

  问题 (8)

  ✖ Timestamp injected into the cacheable prefix [cache/no-timestamp]
    a:system:3:6
    ISO datetime literal found in the prefix — it changes between calls and breaks the cache.
    > 当前时间：2026-12-06 01:52:33
    ≈ 501 tokens/call at risk
    → Move volatile values out of the cached prefix: put the clock after the stable part, or send it in a user message / tool result instead of the system prompt.

  ✖ Prefix changed between two recorded requests [cache/prefix-drift]
    Only 6% of the prefix is stable — the two requests diverge at line 3.
    > 当前时间：2026-12-06 01:52:33
    ≈ 497 tokens/call at risk
    → Move everything that differs between the two requests after the shared prefix. Stable content first, volatile content last.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    a:system:4:7
    Volatile value {{session_id}} in the cacheable prefix — it is per-request state, so the cached prefix never hits.
    > 会话 ID：{{session_id}}
    ≈ 496 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    a:system:5:7
    Volatile value {{request_id}} in the cacheable prefix — it is per-request state, so the cached prefix never hits.
    > 请求 ID：{{request_id}}
    ≈ 488 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    a:system:6:16
    2 volatile values in the prefix: alice@example.com, tenant_7f3a9c — they change per request, so the cached prefix never hits.
    > 用户：Alice Chen <alice@example.com>，租户：tenant_7f3a9c
    ≈ 481 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

  ℹ Tool definitions may reorder between calls [cache/tool-order]
    a:tools
    Tool definitions are not in a stable (sorted) order.
    → Serialise tools from a fixed array instead of an unordered container — object-key order or Map iteration can change between runs.

  ℹ Tool schema quality issues [tooling/schema-quality]
    a:tools:3:5
    Tool "search_orders" schema: "required" is empty while 3 parameters are declared.
    → Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema — the model selects tools from this text alone.

  ℹ Tool schema quality issues [tooling/schema-quality]
    a:tools:41:5
    Tool "create_refund" schema: 3 parameter(s) without a description (order_no, amount, reason).
    → Give every tool and parameter a concrete description (a short sentence, not a one-word label) and an explicit object parameter schema — the model selects tools from this text alone.

────────────────────────────────────────────────────────────────
  预估浪费  ¥60.12 / 每月  · 每天 ¥2.00  · 每次 ¥0.0005
  501 每次调用被重复计费的 token × 日均调用 4000 × 模型 DeepSeek-V4-Flash (¥1/M input)

  下一步
  · cache-lint /home/user/cache-lint/examples/diff/before.json ↔ /home/user/cache-lint/examples/diff/after.json --markdown   # paste into a PR
  · cache-lint /home/user/cache-lint/examples/diff/before.json ↔ /home/user/cache-lint/examples/diff/after.json --badge cache-lint.svg
  · docs/rules.md  # every rule explained
```
<!-- auto:diff:end -->

One second and one trace id apart, and only 6% of the prefix survives: the divergence is on
line 3, everything after is new input. Every turn re-sends the system prompt and tools; the
cache only keeps the first 34 tokens.

## Install

> Until the package is published (or when running from a clone), replace `npx cache-lint`
> with `node dist/cli.js` after one `node scripts/build.mjs`.


```bash
npx cache-lint ./agent.json       # one-off, nothing installed
npm i -g cache-lint               # global
```

Node 20+. Zero runtime dependencies (only `node:fs`, `node:path`, `node:util`), so `npx` pulls
one small tarball: no build step, no network at runtime, nothing added to your project.

## Input modes

| mode | command | output | use when |
|---|---|---|---|
| snapshot | `cache-lint agent.json` | score, file:line findings, monthly waste | you have `{system, tools, messages}` |
| diff | `cache-lint --diff a.json b.json` | common-prefix percentage, divergence line | you captured two real requests |
| request log | `cache-lint requests.jsonl` | cache ceiling, consecutive stability, worst pair | you have logs or a capture of real traffic |
| directory | `cache-lint ./src` | file:line findings | prompts are assembled in code |
| stdin | `cat prompt.txt \| cache-lint --stdin` | snapshot-style report | you only have the prompt text |

A snapshot is the cached part of a request:

```json
{
  "name": "support-agent",
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "system": "You are a support agent …",
  "tools": [{ "name": "search_orders", "description": "…", "parameters": { } }],
  "messages": [{ "role": "user", "content": "Where is my order?" }]
}
```

Raw OpenAI (``tools[].function``), Anthropic (``tools[].input_schema``) and OpenAI Responses
(``instructions``) payloads are normalized automatically — no rewriting needed.

Directory mode walks `.md .txt .ts .js .py .json .yaml .prompt .jinja .go .rs .java` (skipping
`node_modules`, `dist`, `build`, `coverage`, `.git`; max 500 files / 1 MB each) and reports
`file:line`. It is heuristic by design; use `--diff` when you need certainty.

### Why two snapshots are not enough

`--diff` compares two requests, so the number depends on which pair you picked: the most similar
pair overestimates, the least similar underestimates. The real benefit is capped by the prefix
**every request shares** — one request with its own timestamp at the top pushes the common prefix
back to that line.

Request-log mode (`.jsonl` / `.ndjson`, one OpenAI / Anthropic / AI Ping request body per line,
normalized automatically) measures it. On `examples/request-log.jsonl`: **20 requests, cache
ceiling 12% (33/272 tokens)**, median stability between consecutive requests **13%**, worst pair
**#10** (divergence at line 3, `当前时间：2026-12-06 09:19:09`).

- **cache ceiling** — only 12% of the prefix is shared by all 20 requests. That is a hard cap:
  even at a perfect hit rate, 12% of the input is all caching can save.
- **median consecutive stability** — 13% means each turn rewrites almost the whole prefix.
- **worst #N** — the least stable pair and the line where it diverges.

`--diff` answers "how different are these two requests?"; the log answers "what can this traffic
ever hit?".

## Rules

`cache-lint --list-rules` prints the live list. Twelve rules ship today:

| id | severity | catches | fix |
|---|---|---|---|
| [`cache/no-timestamp`](./docs/rules.md#cacheno-timestamp) | error | clock values in the prefix (ISO datetime, `new Date()`, "Current time:") | move the clock to the user turn or a tool result |
| [`cache/no-random-id`](./docs/rules.md#cacheno-random-id) | error | per-call IDs (uuid, nanoid, session_id) in the prefix | generate IDs after the cacheable prefix |
| [`cache/tool-order`](./docs/rules.md#cachetool-order) | warn | unstable or duplicate tool definitions | serialize from a fixed array, sort by name |
| [`cache/prefix-drift`](./docs/rules.md#cacheprefix-drift) | error | two requests share too little prefix (`--diff` only) | stable content first, volatile content last |
| [`cache/series-instability`](./docs/rules.md#cacheseries-instability) | error | a batch of real requests shares too little prefix (`.jsonl` logs only) | find what changes per request and move it after the shared prefix |
| [`cache/dynamic-context`](./docs/rules.md#cachedynamic-context) | error | user / tenant / session values interpolated into the prefix | keep dynamic context in the user turn |
| [`cache/retrieval-in-prefix`](./docs/rules.md#cacheretrieval-in-prefix) | error | retrieved RAG chunks pasted into the prefix | instructions first, retrieved chunks in the user turn |
| [`cache/unstable-iteration`](./docs/rules.md#cacheunstable-iteration) | warn | prompt or tool list built from `Object.keys` / `Map` / `Set` | iterate in a fixed order |
| [`cache/multi-system-message`](./docs/rules.md#cachemulti-system-message) | warn | several system messages, or a system message rewritten per turn | keep one constant system message |
| [`cache/signed-url`](./docs/rules.md#cachesigned-url) | error | signed / expiring URLs in the prefix or tool schemas | resolve URLs at call time |
| [`cost/huge-prefix`](./docs/rules.md#costhuge-prefix) | info | cacheable prefix above 8,000 tokens | check stability — churn costs scale with size |
| [`tooling/schema-quality`](./docs/rules.md#toolingschema-quality) | info | tool schemas missing descriptions, vague parameters | add descriptions, tighten `required` |

Each rule's trigger, bad/good example and `impactTokens` math is in
[docs/rules.md](./docs/rules.md).

## Cost model

Input tokens only — prompt caching discounts input, never output. This tool does not estimate
output, retries or latency.

Prices come from the AI Ping model catalogue (`https://www.aiping.cn/api/v1/models`, snapshot
2026-12-06, 132 models, CNY per 1M tokens) and ship inside the package: no fetch at runtime.

```
wastedTokensPerCall = max(impactTokens across findings), capped at the cacheable prefix size
costPerCall(¥)      = wastedTokensPerCall / 1,000,000 × model input price
costPerMonth(¥)     = costPerCall × callsPerDay × 30
```

Demo: `501 / 1,000,000 × ¥1 = ¥0.000501` → ¥2.00/day → **¥60.12/month** at 4,000 calls/day.
Switch models with `--model Qwen3.8-Max` (¥12/M input) and only the price changes.

`callsPerDay` precedence: `--calls` > snapshot field > config file > default 1,000. It only
affects the amount, never the findings.

## GitHub Action

```yaml
name: prompt-cache
on: [pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: cache-lint/cache-lint@v0.1.0
        with:
          path: examples/unstable-agent/agent.json
          fail-on: error
          model: DeepSeek-V4-Flash
          calls: 4000
          markdown-out: cache-lint-report.md
```

The composite action sets up Node (no dependency install), runs the linter, appends the
Markdown report to `$GITHUB_STEP_SUMMARY` so the score and monthly waste show up on the job page,
and exits with the linter's code.

| input | default | meaning |
|---|---|---|
| `path` | `.` | file or directory to lint |
| `min-score` | empty | exit 1 below this score |
| `fail-on` | `none` | `error` / `warn` / `info` / `none` |
| `model` | empty | model id from the AI Ping price table |
| `calls` | empty | requests per day |
| `markdown-out` | empty | also write the report to this path |

The action runs `dist/cli.js` when the checkout has it. The source repository does not commit
`dist/` (it is git-ignored), so when the action is referenced from a git tag it installs the same
version from npm (`npx cache-lint@<version>`, read from the action's own `package.json`) — the
same code runs either way.

## Config and exit codes

`cache-lint.config.json` in the repo root; CLI flags win over it:

```json
{
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "minScore": 80,
  "failOn": "error",
  "locale": "zh",
  "rules": { "cache/tool-order": "warn", "tooling/schema-quality": "off" }
}
```

`rules` entries are `off` or a severity override. Exit codes: `0` clean, `1` policy violation
(`--min-score` / `--fail-on`), `2` usage or IO error — a typo in a path is never reported as a
lint failure.

## FAQ

**Why no tokenizer?** Zero dependencies, offline, no per-model wasm files. The question is
"is this prefix stable", not "what is my bill to the token". `src/core/tokenize.ts` counts CJK
characters as 1 token, everything else at 4 chars/token, rounded up — within roughly 10–15%.
That does not change "the timestamp on line 3 kills the next 501 tokens", nor the decision to
fix it. For exact tokens, use your provider's usage report.

**How is this different from ATM or LangFuse?** ATM (AI Ping's Agent Token Manager) is a ledger:
it records what you already spent. LangFuse/Helicone are observability: traces, latency, cost per
request after you ship. cache-lint is a checkup: it reads the code and the prompt and explains
*why* the cache misses and which line to change — no SDK, no proxy, no API key, no traffic
required.

**Does it upload my prompt?** No. Zero runtime dependencies, no network calls, no telemetry;
prices are a bundled JSON snapshot. The only time prompt text leaves the process is when you
share the report yourself — `--json` / `--markdown` include up to 160 characters of the offending
line per finding.

**Why is the score not a hit rate?** The score is a penalty model: each rule costs its highest
observed severity once — error 24, warn 9, info 3 — and any `error`-level finding caps the letter
grade at C (the number is unchanged), because a prefix that provably misses on every call must
not read as "B, mostly fine". Grades: A: ≥90, B: ≥75, C: ≥60, D: ≥40, F below. A static analyzer
cannot know your provider's cache implementation or traffic distribution; what it can know is how
many prefix tokens your code makes unreusable, which is what `impactTokens` and the monthly amount
express. For the real hit rate, use `--diff`: the common-prefix share is the upper bound.

## Roadmap

- **0.2** — sample real traffic: accept a captured sequence of request bodies and report the
  stability distribution instead of pairwise diffs; deeper prompt-building rules for Python/Go.
- **0.3** — price-table refresh against the live AI Ping catalogue; compare one prompt's monthly
  cost across several models.
- **Ongoing** — community rules (one file + two tests each, see
  [CONTRIBUTING.md](./CONTRIBUTING.md)), pre-commit hook, editor integration.

## Development

```bash
npm run build      # node scripts/build.mjs (tsc + prices.json copy, no symlinks needed)
npm test           # node scripts/build.mjs && node --test
npm run demo
npm run verify:pack
```

Architecture, adding a rule and adding a model price: [docs/architecture.md](./docs/architecture.md).
MIT licensed.
