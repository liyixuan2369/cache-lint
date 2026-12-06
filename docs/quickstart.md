# Quickstart

Four scenarios, each one copy-pasteable. Node 20 or newer is the only prerequisite —
cache-lint has no runtime dependencies, so `npx` downloads one tarball and nothing else.

```bash
node --version   # v20.x or newer
```

> Running from a clone instead of npm? Replace `npx cache-lint` with `node dist/cli.js`
> (`node scripts/build.mjs` once first).


## Scenario 1 — check one agent snapshot

A snapshot is the part of a request that gets cached: the system prompt, the tool schemas and
the model settings. Save the request you actually send as `agent.json`:

```json
{
  "name": "support-agent",
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "system": "你是「小满」跨境电商客服助手。\n\n当前时间：2026-12-06 01:52:33\n会话 ID：{{session_id}}\n\n# 角色\n你负责处理订单查询、退换货、物流催单三类问题。",
  "tools": [
    {
      "name": "search_orders",
      "description": "按邮箱或订单号搜索订单",
      "parameters": {
        "type": "object",
        "properties": { "email": { "type": "string", "description": "买家邮箱" } },
        "required": []
      }
    }
  ],
  "messages": [{ "role": "user", "content": "我的订单还没到，帮我看下" }]
}
```

Run it:

```bash
npx cache-lint ./agent.json
```

Expected shape of the output:

```
cache-lint v0.1.0  ·  /tmp/quickstart-agent.json
────────────────────────────────────────────────────────────────
  评分  52/100   ██████████░░░░░░░░░░   D
  2 error · 0 warn · 0 info · 2 rules

  问题 (2)

  ✖ Timestamp injected into the cacheable prefix [cache/no-timestamp]
    system:3:6
    ISO datetime literal found in the prefix — it changes between calls and breaks the cache.
    > 当前时间：2026-12-06 01:52:33
    ≈ 117 tokens/call at risk
    → Move volatile values out of the cached prefix: put the clock after the stable part, or send it in a user message / tool result instead of the system prompt.

  ✖ Per-request user/tenant context injected into the cacheable prefix [cache/dynamic-context]
    system:4:7
    Volatile value {{session_id}} in the cacheable prefix — it is per-request state, so the cached prefix never hits.
    > 会话 ID：{{session_id}}
    ≈ 112 tokens/call at risk
    → Move per-request values out of the prefix: interpolate them into the user message or return them from a tool, and keep only byte-stable text in the system prompt and tool schemas.

────────────────────────────────────────────────────────────────
  预估浪费  ¥14.04 / 每月  · 每天 ¥0.468  · 每次 ¥0.0001
  117 每次调用被重复计费的 token × 日均调用 4000 × 模型 DeepSeek-V4-Flash (¥1/M input)

  下一步
  · cache-lint /tmp/quickstart-agent.json --markdown   # paste into a PR
  · cache-lint /tmp/quickstart-agent.json --badge cache-lint.svg
  · docs/rules.md  # every rule explained
```

The report tells you three things: which line breaks the cache, how many tokens are re-billed
per call from that point on, and what that costs per month at your call volume.

Want a different output?

```bash
npx cache-lint ./agent.json --markdown > report.md    # PR comment
npx cache-lint ./agent.json --json | jq .score        # machine-readable
npx cache-lint ./agent.json --badge cache-lint.svg    # SVG badge, written offline
npx cache-lint ./agent.json --locale en               # English labels
```

If the snapshot came straight off the wire, you can skip hand-copying: `loader.ts` normalizes
OpenAI (`messages` + `tools[].function`), Anthropic (`system` + `tools[].input_schema`) and
OpenAI Responses (`instructions`) payloads into the canonical shape.

## Scenario 2 — gate a pull request in CI

Add the repository config so every run uses the same defaults:

```json
{
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "minScore": 80,
  "failOn": "error",
  "rules": {
    "cache/tool-order": "warn"
  }
}
```

`minScore` and `failOn` turn the report into a policy gate:

| flag | effect |
|---|---|
| `--min-score 80` | exit `1` when the score is below 80 |
| `--fail-on error` | exit `1` when any `error` finding exists |
| `--fail-on warn` | exit `1` on `warn` or `error` |
| `--fail-on none` | never fail on findings (default) |

In GitHub Actions, use the bundled composite action:

```yaml
name: prompt-cache
on: [push, pull_request]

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

The action sets up Node, runs the linter, appends the Markdown report to
`$GITHUB_STEP_SUMMARY` (so the score and the monthly waste appear on the job page) and fails the
step with the linter's exit code. `markdown-out` additionally keeps the report as a file you
can upload or commit.

Without the action, the same thing in two lines:

```bash
npm i -g cache-lint
cache-lint ./agent.json --markdown > report.md || exit 1
```

Exit codes are the contract: `0` clean, `1` policy violation, `2` usage/IO error. A typo in a
path is never reported as a lint failure.

## Scenario 3 — find drift between two real requests

Log two request bodies from the same agent — for example the first call of an hour and the
call after a conversation turn — then diff them. No guessing, the tool measures the common
prefix directly:

```bash
npx cache-lint --diff ./request-1.json ./request-2.json
```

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

Read it as: 34 of the 531 prefix tokens survived; everything after line 3 is re-billed on every
call. Move the volatile line to the end of the prefix (or out of the system prompt entirely)
and re-diff. When `前缀稳定性` reaches 98%+, `cache/prefix-drift` stays silent.

The two files only need the cacheable part — a snapshot works:

```bash
npx cache-lint --diff before.json after.json --markdown > drift.md
npx cache-lint --diff before.json after.json --model Qwen3.8-Max   # price it for another model
```

Common recipes:

- **Time-dependent prompts**: diff two calls a minute apart; any clock line will show up as
  the divergence point.
- **A/B tests**: diff the control and the variant; if they share 98%+ of the prefix, the cache
  is doing its job, otherwise the experiment is paying full price for the whole prompt.
- **After a refactor**: diff the request before and after; a drop in stability means you moved
  dynamic data into the cached prefix.

## Scenario 4 — get the cache ceiling from a request log

Two snapshots answer "how different are these two requests". A log answers the more useful
question: **across this traffic, what is the most caching can ever save?** Export the cacheable
part of N real requests, one JSON object per line (`.jsonl` or `.ndjson`; OpenAI, Anthropic and
AI Ping payloads are normalized automatically), then:

```bash
npx cache-lint requests.jsonl
```

With the repo's `examples/request-log.jsonl` (20 requests shaped like a real support agent):

```
请求日志  20 次请求  ·  缓存天花板 12%  (33/272 tokens)
相邻稳定度中位 13%  ·  worst #10 (当前时间：2026-12-06 09:19:09)
```

Read it as: all 20 requests share only 33 of 272 prefix tokens, so **12% is the ceiling** — even
a perfect provider cache cannot save more. The median consecutive stability (13%) says each turn
rewrites almost everything, and `worst #10` points at the first line that diverges, the clock.

The `cache/series-instability` rule turns that into a normal finding, and the raw numbers are in
the JSON output:

```bash
npx cache-lint requests.jsonl --json | jq '.series | {requests, ceiling, medianStability}'
```

To collect a log: capture request bodies with your proxy or gateway and keep one per line. The
ceiling only needs the cacheable prefix (`system` + `tools`), so full request bodies are the
safest capture.

## Piping a system prompt

When you only have the prompt text, skip the JSON:

```bash
cat system-prompt.txt | npx cache-lint --stdin
npx cache-lint - < system-prompt.txt      # same thing
```

The whole stdin becomes the `system` subject, so the same rules apply.

## Scanning a directory

For code that builds prompts by hand, point the linter at the source tree:

```bash
npx cache-lint ./src
```

It walks `.md .txt .ts .js .py .json .yaml .yml .toml .prompt .jinja .go .rs .java`, skips
`node_modules`, `dist`, `build`, `coverage` and `.git`, stops at 500 files / 1 MB per file, and
reports file:line. This mode is heuristic: it finds the *pattern* (a timestamp built into a
template, a tool list derived from `Object.keys()`), not the runtime behaviour. Use snapshot and
diff modes when you need certainty.
