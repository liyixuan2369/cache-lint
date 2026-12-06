# Rules

Every rule answers one question: *does this make the cacheable prefix change between calls?*
If it does, everything from the mutation to the end of the prefix is billed at full input price
on every request. `impactTokens` is exactly that number — the tokens from the first volatile
byte to the end of the subject — and the engine takes the maximum across findings as "tokens
re-billed per call".

Rule ids are `<category>/<slug>`. `cache-lint --list-rules` prints the live list; this page
explains what each one means and how to fix it.

| id | severity | what it catches |
|---|---|---|
| [`cache/no-timestamp`](#cacheno-timestamp) | error | clock values in the prefix |
| [`cache/no-random-id`](#cacheno-random-id) | error | random / per-request identifiers |
| [`cache/tool-order`](#cachetool-order) | warn | non-deterministic tool ordering, duplicate names |
| [`cache/prefix-drift`](#cacheprefix-drift) | error | two real requests share too little prefix (`--diff`) |
| [`cache/series-instability`](#cacheseries-instability) | error | a batch of real requests shares almost no prefix (`.jsonl` log) |
| [`cache/dynamic-context`](#cachedynamic-context) | error | user / tenant / session values interpolated into the prefix |
| [`cache/retrieval-in-prefix`](#cacheretrieval-in-prefix) | error | retrieved RAG chunks pasted into the cacheable prefix |
| [`cache/unstable-iteration`](#cacheunstable-iteration) | warn | prompt or tool list built by iterating an unordered container |
| [`cache/multi-system-message`](#cachemulti-system-message) | warn | more than one system message, or a system message rewritten per turn |
| [`cache/signed-url`](#cachesigned-url) | error | signed / expiring URLs in the prefix |
| [`cost/huge-prefix`](#costhuge-prefix) | info | cacheable prefix is large enough that any churn is expensive |
| [`tooling/schema-quality`](#toolingschema-quality) | info | tool schemas that waste tokens or confuse the model |

Severity can be changed per rule in the config; `off` disables the rule entirely. See
[Turning rules off](#turning-rules-off).

---

## `cache/no-timestamp`

**Symptom.** The system prompt (or a tool description) contains a real clock value: an ISO
datetime, `new Date()`, `Date.now()`, `datetime.now()`, `time.time()`, `System.currentTimeMillis()`,
a `{{now}}` placeholder, or prose like "Current time: …" / "当前时间：…".

**Why it breaks the cache.** Prefix caching hashes a fixed prefix. A clock moves the first
differing byte to line 1–3 of the prompt, so the provider treats the *entire* prefix as new on
every call and bills it at full input price. Nothing after the timestamp can be reused.

**Bad**

```ts
const system = `当前时间：${new Date().toISOString()}
你是客服助手，负责订单查询、退换货和物流催单。`;
```

**Good**

```ts
const system = `你是客服助手，负责订单查询、退换货和物流催单。

# 运行时上下文
当前时间会在用户消息中提供，不要假设。`;

// per call — after the cached prefix
const userTurn = `[现在是 ${now}] 我的订单还没到，帮我看下`;
```

**impactTokens.** Estimated tokens from the timestamp to the end of the subject. If the
timestamp sits on line 3 of a 500-token prompt, the report says `≈ 501 tokens/call` (the whole
tail is re-billed), not "the timestamp is 20 tokens".

**Prompt text vs source code.** In a prompt subject (snapshot `system`, `tools`, `messages`,
stdin) a clock literal is an `error` and carries `impactTokens`. In a scanned source file the
rule only looks for clock *generators* (`new Date()`, `Date.now()`, …) and reports them as
`warn` with `impactTokens: 0`: a date in a price table or changelog is data, and the rule cannot
prove the value reaches the prompt.

**False positives.** Prose that merely *mentions* the current time is weaker evidence than a
literal. A mention with no digits and no `{{ }}` placeholder (e.g. "当前时间会在用户消息中
提供") is not reported; a real literal or a template placeholder is.

**Turn it off**

```json
{ "rules": { "cache/no-timestamp": "off" } }
```

---

## `cache/no-random-id`

**Symptom.** `Math.random()`, `crypto.randomUUID()`, `uuid()`, `nanoid()`, `uuid4()`,
`UUID.randomUUID()`, `uuid.New()`, a session/request/trace id field, or a generated ID string
in the prefix.

**Why it breaks the cache.** Every call gets a fresh value. Same failure mode as the timestamp:
one volatile byte near the top invalidates everything after it.

**Bad**

```json
{
  "system": "会话 ID：{{session_id}}\n请求 ID：{{request_id}}\n你是客服助手……"
}
```

**Good**

```json
{
  "system": "你是客服助手……",
  "messages": [
    { "role": "user", "content": "[session=s_9f2b71c4] 我的订单还没到" }
  ]
}
```

Keep IDs in the user turn, in metadata your logging pipeline reads, or in a tool result. They
do not belong in the cached prefix.

**impactTokens.** From the ID to the end of the subject, when the subject is prompt text.

**Severity nuance.** A generator call in prompt text (`{{uuid()}}`, or a rendered
`Math.random()` line) is an `error`. A prose mention like `request_id:` is `warn` because it may
not be interpolated at runtime; a generator found in a scanned source file is also `warn` with
`impactTokens: 0`, since only some call sites render the prefix.

---

## `cache/tool-order`

**Symptom.** The serialized tool list is not in a deterministic order (for example built from
`Object.keys(...)` / a `Map` / a `Set`), two tools share a name, or application code derives the
tool list from an unordered container near the words `tools` / `function_definitions`.

**Why it breaks the cache.** Tool definitions are part of the cached prefix, serialized after
the system prompt. The same set in a different order is a different prefix. A duplicate name is
worse: providers serialise it twice and the model cannot reliably choose between them.

**Bad**

```ts
const tools = Object.keys(registry).map((name) => registry[name].schema);
const body = { model, system, tools, messages };
```

**Good**

```ts
const TOOL_ORDER = ['search_orders', 'get_logistics', 'create_refund'] as const;
const tools = TOOL_ORDER.map((name) => registry[name].schema);
```

**Severity and impactTokens.** The rule's default severity is `warn`, but the checks report
their own levels: duplicate tool names are an `error` (the prefix is ambiguous on every call),
and a merely unsorted list is `info`. The code-level scan (tool list built from `Object.keys` /
`new Map` / `new Set`) reports `impactTokens: 0` — order is stable for a given run, so it cannot
prove a cache break; it flags a source of drift.

**Turn it down**

```json
{ "rules": { "cache/tool-order": "info" } }
```

---

## `cache/prefix-drift`

**Symptom.** Only active with `--diff a.json b.json`. It compares two real requests — system
prompt plus serialized tools — and reports when less than 98 % of the prefix is shared.

**Why it breaks the cache.** This is the direct measurement, not a heuristic: the length of the
common prefix *is* what the provider can reuse. If the two requests diverge at line 3, everything
after line 3 is new input on the second call.

**Bad** (two calls one second apart)

```
request 1: …\n当前时间：2026-12-06 01:52:33\n会话 ID：{{session_id}}\n…
request 2: …\n当前时间：2026-12-06 01:52:34\n会话 ID：{{session_id}}\n…
```

```
前缀稳定性 6%  (34/531 tokens; 分歧出现在第 3)
```

**Good**

```
前缀稳定性 99%  (526/531 tokens; 分歧出现在第 27)
```

The divergence point is now at the end of the prompt, so almost everything is reusable.

**impactTokens.** `totalTokens − stableTokens` for the first request: the tokens that are
re-billed because of the drift.

**Severity.** `< 70 %` stable → `error`; `< 90 %` → `warn`; `< 98 %` → `info`; `≥ 98 %` → silent.

**How to fix.** Sort the prefix by volatility: stable instructions first, tenant/user context
next, the per-request values last. Then re-run the diff — the percentage should jump.

---

## `cache/series-instability`

**Symptom.** Only active for a request log (`.jsonl` / `.ndjson`, one request body per line,
at least two requests). The rule takes the cacheable prefix of every request in the log — system
prompt plus serialized tools — and computes the longest prefix shared by **all** of them. It
fires when that shared prefix is less than 95 % of the largest request.

**Why it breaks the cache.** The cache ceiling is an intersection, not a pairwise number: one
request with its own timestamp near the top lowers the ceiling for the entire batch.
A `--diff` on a lucky pair can look healthy while real traffic can never hit. This is the only
rule that measures the ceiling across N requests; it is a hard upper bound on the cache hit rate.

**Bad** — `examples/request-log.jsonl` (20 requests, each with its own clock, session id and
user email at the top):

```
请求日志  20 次请求  ·  缓存天花板 12%  (33/272 tokens)
相邻稳定度中位 13%  ·  worst #10 (当前时间：2026-12-06 09:19:09)
```

Only 33 of the 272 prefix tokens are shared by all 20 requests. The worst consecutive pair
(`#10`) diverges on line 3, at the clock value.

**Good.** Move the clock, session id and user identity into the user turn, and keep the system
prompt plus tool schemas byte-stable. The shared prefix then becomes the whole instructions and
tool block — for this workload the ceiling approaches 100 %, and the adjacent-request median
follows it.

**impactTokens.** `maxTokens − commonTokens`: the tokens re-billed on every call because the
batch never converges on a shared prefix.

**Severity.** ceiling `< 50 %` → `error`; `< 80 %` → `warn`; `< 95 %` → `info`; `≥ 95 %` → silent.

**Turn it off**

```json
{ "rules": { "cache/series-instability": "off" } }
```

The raw numbers behind the finding are also in `--json` under `series` — see the JSON output
contract in [architecture.md](./architecture.md#json-output-contract).

---

## `cache/dynamic-context`

**Symptom.** Per-user or per-request values are interpolated into the prefix: templating
placeholders such as `{{user.name}}`, `{{session_id}}`, `{{request_id}}`, `{{tenant}}`,
`${user.email}`, a rendered line like `用户：Alice Chen <alice@example.com>，租户：tenant_7f3a9c`,
or a trace id (`tr_…`, `req_…`, `sess_…`).

**Why it breaks the cache.** The prefix is now different for every user, session or request.
A cache hit becomes impossible even when the instructions themselves never change. This is the
most common shape in multi-tenant agents: the prompt *looks* static, but it is personalized at
the top.

**Bad**

```ts
const system = `你是电商客服助手。
用户：${user.name} <${user.email}>，租户：${tenant.id}
会话：{{session_id}}`;
```

**Good**

```ts
const system = `你是电商客服助手。`;
const userTurn = `[用户 ${user.name} (${user.email})，租户 ${tenant.id}]
我的订单还没到，帮我看下`;
```

If the model truly needs the context early, put it *after* the stable instructions, so the
cacheable part is still the head of the prompt.

**impactTokens.** From the start of the offending line to the end of the subject.

**Notes.** The rule skips any line already reported by `cache/no-timestamp` or
`cache/no-random-id` ("first rule wins"), so one line is never counted twice. It matches
templating (`{{…}}`, `${…}`) for user, tenant, session, request, trace, account, customer, email,
uid, visitor, locale, timezone and client identifiers, plus trace ids (`tr_9f2b71c4`), tenant
ids (`tenant_7f3a9c`), demo emails (`alice@example.com`) and Chinese prose of the form
`用户：Alice <alice@example.com>`.

---

## `cache/retrieval-in-prefix`

**Symptom.** Retrieved documents are pasted into the system prompt (or the messages prefix):
a heading such as `知识片段` / `检索到` / `参考资料` / `Retrieved documents:` / `Context:`, or
chunk id lines like `[doc_1]`, `[chunk-12]`, `[source_3]`.

**Why it breaks the cache.** RAG context is different on every request by design. If it lands
inside the system prompt — especially *before* the instructions and tool schemas — the first
chunk invalidates everything after it, so the instructions, the tools and the conversation
history are all re-billed at full price. This is the most expensive version of the same
mistake: the stable part is tiny, the volatile part is huge.

**Bad**

```ts
const system = `参考资料：
[doc_1] 退换货政策：……
[doc_2] 物流时效说明：……

你是客服助手，按上面的资料回答用户问题。`;
```

**Good**

```ts
const system = `你是客服助手，只依据用户消息里提供的资料回答；资料不足时直接说明。`;

const messages = [
  { role: 'user', content: `参考资料：\n[doc_1] …\n[doc_2] …\n\n问题：我的订单能退吗？` },
];
```

The retrieval keeps changing, but now it changes *after* the cacheable prefix. The stable
instructions and tool schemas are reused; only the tail is billed.

**impactTokens.** From the first retrieval marker to the end of the subject — for the common
layout that puts retrieval first, that is the whole prompt.

**False positives.** A lone heading with no chunk payload (`chunkLines === 0` and no
retrieval-like text) does not fire: a documentation page that merely mentions "retrieved
documents" is not a retrieval call site. Only `system` and `messages` subjects are scanned.

**Turn it off**

```json
{ "rules": { "cache/retrieval-in-prefix": "off" } }
```

---

## `cache/unstable-iteration`

**Symptom.** Code builds the prompt or the tool list by iterating an unordered container:
`Object.keys/values/entries(...)`, `for…in`, `[...new Set(...)]`, or `for (const x of map)` —
within a window that also mentions `prompt`, `system` or `tools`.

**Why it breaks the cache.** Iteration order is not guaranteed to be stable across processes,
versions or data insertion orders. The prompt looks identical in review but serializes
differently at runtime, so the cache misses intermittently — the hardest kind to debug.

**Bad**

```ts
const system = `可用工具：\n${Object.keys(toolMap).map((k) => `- ${k}`).join('\n')}`;
```

**Good**

```ts
const SYSTEM_TOOLS = ['search_orders', 'get_logistics', 'create_refund'];
const system = `可用工具：\n${SYSTEM_TOOLS.map((k) => `- ${k}`).join('\n')}`;
```

**impactTokens.** `0`. The rule cannot know which values were emitted, so it does not claim a
cache break — it flags a nondeterminism source. Fixing it costs nothing and removes a class of
intermittent misses. It only scans source files, looks ±3 lines around the match for a
prompt/system/tools mention, and leaves the "tool list from `Object.keys`" case to
`cache/tool-order` so the same line is not reported twice.

---

## `cache/multi-system-message`

**Symptom.** Two or more `role: "system"` (or `developer`) messages in one request, or code that
`unshift`/`push`es a system message inside a loop (a system message rewritten per turn).

**Why it breaks the cache.** Providers concatenate system messages into one prefix. A second
system message that changes per turn — a memory summary, a "current goal" note — sits inside
the cached region and invalidates it every round. Some providers also reorder or merge system
messages, so the exact bytes are not stable.

**Bad**

```ts
messages.unshift({ role: 'system', content: `本轮目标：${goal}` });   // every turn
```

**Good**

```ts
const messages = [
  { role: 'system', content: BASE_PROMPT },                  // constant
  { role: 'user', content: `本轮目标：${goal}\n\n我的订单还没到` },
];
```

**impactTokens.** `0`. The rule flags a structural risk; the actual loss depends on what the
second system message contains. `cache/prefix-drift` will price it if you diff two real calls.
It detects both shapes: two or more `role: "system"` messages in a snapshot (or two `[system]`
lines in serialized messages), and `.unshift()` / `.push()` / `.splice()` inside a loop that
mentions a system role, in scanned source files.

---

## `cache/signed-url`

**Symptom.** A temporary or signed URL appears in the system prompt or in a tool description:
`X-Amz-Signature=…`, `?sig=…`, `token=…`, `expires=…`, `Signature=…`.

**Why it breaks the cache.** Signed URLs carry a timestamp and a signature that change every
time they are generated. A file or image URL inside a tool description therefore rotates the
tool schema on every session and invalidates the entire prefix.

**Bad**

```json
{
  "name": "read_invoice",
  "description": "读取发票 PDF：https://cdn.example.com/inv-1.pdf?X-Amz-Signature=…&expires=1730000000",
  "parameters": { "type": "object", "properties": {} }
}
```

**Good**

```json
{
  "name": "read_invoice",
  "description": "读取发票 PDF。参数 invoice_id 由用户消息提供。",
  "parameters": {
    "type": "object",
    "properties": { "invoice_id": { "type": "string", "description": "发票 ID" } }
  }
}
```

Resolve the signed URL at call time, inside the tool, not in the schema.

**impactTokens.** From the signed URL to the end of the subject in prompt text. In scanned
source files the finding needs a full `http(s)://` URL on the line (a bare `token=` config key is
not a prompt-cache problem) and carries `impactTokens: 0`.

---

## `cost/huge-prefix`

**Symptom.** The cacheable prefix (system + tools) is larger than 8,000 estimated tokens
(strictly greater; exactly 8,000 does not fire).

**Why it matters.** Caching discounts exactly the part that is expensive. A 9k-token prefix
with a stable head saves the most money — and loses the most when anything near the top drifts.
The rule is a prompt to look at the ratio, not a claim that something is broken.

**What to do.** Check `--diff` stability and the per-rule findings. If the prefix is stable,
nothing to fix: that is the best-case shape for prefix caching. If it drifts, the loss scales
with prefix size, so fixing the first volatile line pays back more than in a small prompt.

**impactTokens.** `0` — it reports size, not waste.

---

## `tooling/schema-quality`

**Symptom.** Tool definitions that are expensive or confusing to serialize: a missing
`description` or one shorter than 12 characters, `parameters` that is not an object,
`parameters.type` that is not `"object"`, `required: []` while the schema declares 3 or more
properties, or parameters without their own `description`.

**Why it matters.** These do not break the cache by themselves, but tool schemas are part of the
cached prefix: every wasted token is paid on every call, and vague schemas make the model guess,
which produces retries — and retries are full-price calls with a different tail.

**Bad**

```json
{
  "name": "q",
  "description": "",
  "parameters": {
    "type": "object",
    "properties": {
      "a": { "type": "string" },
      "b": { "type": "string" }
    },
    "required": []
  }
}
```

**Good**

```json
{
  "name": "search_orders",
  "description": "按买家邮箱或订单号查询订单列表，返回最多 20 条。",
  "parameters": {
    "type": "object",
    "properties": {
      "email": { "type": "string", "description": "买家邮箱，与 order_no 二选一" },
      "order_no": { "type": "string", "description": "订单号，与 email 二选一" }
    },
    "required": ["order_no"]
  }
}
```

**impactTokens.** `0` — it reports schema hygiene, not cache breakage.

---

## Turning rules off

Per-rule overrides live in `cache-lint.config.json` (or the file passed to `--config`):

```json
{
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "minScore": 80,
  "failOn": "error",
  "rules": {
    "cache/tool-order": "off",
    "cache/no-random-id": "warn",
    "tooling/schema-quality": "info"
  }
}
```

A value of `"off"` skips the rule before it runs. Any other value (`"error"`, `"warn"`,
`"info"`) overrides its severity, which changes both the report and the score — penalties are
applied once per rule at its highest observed severity (error 24, warn 9, info 3). Any
`error`-level finding also caps the letter grade at C — the score is unchanged, but a prefix
that misses the cache on every call cannot read as "B".

Suppress the repo config for one run by pointing at an empty JSON file:

```bash
echo '{}' > /tmp/empty.json
node dist/cli.js ./agent.json --config /tmp/empty.json
```

## How a rule maps to money

```
impactTokens            = tokens from the first volatile byte to the end of the subject
wastedTokensPerCall     = max(impactTokens) across findings, capped at prefix size
costPerCall             = wastedTokensPerCall / 1e6 × input price (CNY per 1M tokens)
costPerMonth            = costPerCall × callsPerDay × 30
```

Only input tokens are counted. Output, retries caused by bad schemas and the extra latency of a
cache miss are real costs but are out of scope — this tool prices the part it can prove from
the prompt alone.
