# cache-lint

**找出你的 prompt 前缀里每轮都在变的那几行，并算出它每月多花多少钱。**

[English](./README.md) · [简体中文](./README.zh-CN.md) · [规则详解](./docs/rules.md) · [快速上手](./docs/quickstart.md)

Agent 的 prompt 通常是「一大段不变的系统提示 + 工具定义 + 当轮用户消息」。模型厂商的
prefix caching 只缓存**从第一个字节开始、完全相同的连续前缀**（OpenAI、Anthropic、
DeepSeek、Qwen、Kimi 都是这个规则）。所以只要你在第 3 行插一个 `当前时间：…`，后面
几百个 token 就全部作废，每次调用都按全价重新计费——你在账单上看不到这一项，它只是让
input 用量悄悄变高。

cache-lint 是一个零依赖的 Node CLI，静态检查这段前缀：告诉你**哪一行**在破坏缓存、从那一
行起**多少 token 被重复计费**、按你的调用量**每月折合多少钱**。不接模型、不上传 prompt、
不需要 API key。手里有请求日志时，它还能算出这批真实流量的**缓存天花板**。

**在线试用**：https://liyixuan2369.github.io/cache-lint/（纯前端，prompt 不出浏览器）

## 30 秒 demo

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

三行关键信息：

- **501 tokens/call**：从第 3 行的时间戳到 prompt 结尾，共 501 个 token 每次都按全价重算；
- **¥60.12 / 每月**：501 tokens × 日均 4000 次调用 × 30 天 × DeepSeek-V4-Flash 输入价 ¥1/百万 token；
- **评分 46 / D**：扣分来自 4 条 error + 3 条 info，按规则去重扣分，不是按出现次数。

每条 finding 都带四样东西，缺一不可：

1. **位置**（`system:3:6`，文件模式下是 `文件:行:列`）——改哪里；
2. **证据**（`> 当前时间：2026-12-06 01:52:33`）——被命中的那行原文；
3. **代价**（`≈ 501 tokens/call at risk`）——从这一行到结尾有多少 token 不可复用；
4. **改法**（`→` 后面那句）——通常是把这段内容移出前缀，而不是删掉。

把那一行时间挪到用户消息里，再跑一次，分数会回到 100，金额归零：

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

仓库里的对照示例就是这两个文件：`examples/unstable-agent/agent.json` 与
`examples/stable-agent/agent.json`。同一个客服 Agent，stable 版把时间、会话、用户身份移出
前缀，工具按名字排序并补上描述，其余一字未改。

`examples/real-world/` 里还有三个真实形态：编码 Agent（`<env>` 块里有 cwd / git 分支 /
日期 / session id，70 分 C）、RAG 客服（检索片段贴在指令前面，76 分 C、每月 ¥930）、
多租户 SaaS（租户/用户/角色写在 system 里，46 分 D）。三个都因为至少一条 error 被封顶在 C
或更差。

## 一次真实语料的体检

为了避免"感觉很多 prompt 都有问题"这种空话，我们拿公开存档的 Agent 系统提示词跑了一遍。
**口径是静态扫描**（检测会让前缀逐请求变化的写法），不是实测缓存命中率：

```bash
node scripts/bench-corpus.mjs <corpus-dir>   # 仓库自带，可复现
```

- 存档共 2184 个文件（md 1850 / txt 132 / yaml 139 / json 58 / xml 5），本次扫描
  `.md` + `.txt` 共 **1982 份**；
- 按开头特征（`You are` / `你是` / `## Role` 等）识别出 **464 份系统提示词文本**，其余
  1518 份是文档/说明，按代码模式扫描；
- 464 份里 **183 份（39.4%）**至少命中一条规则，**137 份（29.5%）**含有会让前缀缓存
  失效的问题，**剩下的七成没有这类问题**——约三成的系统提示词里，藏着一处会让缓存
  永远命不中的写法；
- 命中文件的 prompt token 里，**52.3%** 处于"每次调用重算"的位置；系统提示词 token
  中位数 **1590**；
- 按规则出现次数：`cache/no-timestamp` 156、`cost/huge-prefix` 106、
  `cache/dynamic-context` 93、`cache/retrieval-in-prefix` 35、`cache/no-random-id` 25、
  `cache/tool-order` 4（`cache/series-instability` 只对请求日志生效，不参与单文件扫描）；
- 交叉校验（全库口径）：1982 份文件里 244 份（12.3%）有任意 finding、179 份（9.0%）有
  error。

两点说明：464 是"按开头特征判定为系统提示词"的子集，不是全部 1982 份；存档里有些日期是
历史文本，静态扫描会把它们当成潜在抖动源，这类误报是这套方法刻意接受的代价。

## 为什么缓存会失效

prefix caching 把这部分当成一个整体：

```
 请求 A:  [ 系统提示(不变) ][ 工具定义(不变) ][ 用户消息(每轮不同) ]
              └────────── 可缓存前缀 ──────────┘

 请求 B:  [ 系统提示 ... │ 第 3 行变了 ][ 工具定义 ][ 用户消息 ]
                          ↑
                    从这里开始全部作废：provider 的缓存 key 是"逐字节相同的前缀"，
                    B 与 A 在第 3 行分叉，之后的内容只能按新 input 计费。
```

直观的后果：

```
 前缀 531 tokens，第 3 行之前只有 34 tokens 稳定
 ├──────── 34 ────────┼──────────────── 497 tokens 每次都重算 ────────────────┤
命中缓存的部分        全价计费的部分（≈ 每次调用多付 93% 的 input）
```

由此得到一条实用规则：**按易变程度排序**。完全不变的指令放最前面，租户/用户级别的上下文
放中间，每轮都会变的值（时间、trace id、本轮目标）放用户消息里。这样即使后半段一直变，
前半段仍然是可命中的前缀；反过来把时间戳写在第一行，等于让后面所有内容陪它一起重算。

这不是理论。仓库里的 `--diff` 模式直接测量两个真实请求：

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

两个请求只差 1 秒、1 个 trace id，公共前缀就只有 6%——因为分歧发生在第 3 行，后面全部
不可复用。**每一轮对话都要重发系统提示和工具定义，缓存却只认前半段。**

## 安装

> 还没发布到 npm 之前（或直接 clone 本仓库时），把文中的 `npx cache-lint` 换成
> `node dist/cli.js`：先 `node scripts/build.mjs` 构建一次，再运行即可。


```bash
# 不安装，直接跑
npx cache-lint ./agent.json

# 或者全局安装
npm i -g cache-lint
cache-lint ./agent.json
```

要求 Node 20 或更新版本。包里没有任何运行时依赖（`dependencies` 为空，只用到
`node:fs` / `node:path` / `node:util` 等内建模块），所以 `npx` 只下载一个很小的 tarball，
不需要编译、不需要网络访问、也不会在你的项目里装任何东西。

```bash
npm i -g cache-lint && cache-lint --version   # cache-lint 0.1.0
```

怎么确认"零依赖"不是宣传口径：

```bash
node -p "require('./package.json').dependencies"   # undefined
```

包里没有 `dependencies` 字段，`npx` 装下来的 tarball 只含 `dist/`、`docs/` 和几个文档文件。

## 输入模式

| 模式 | 命令 | 输出 | 什么时候用 |
|---|---|---|---|
| 快照 | `cache-lint agent.json` | 评分 + finding 行号 + 每月浪费 | 手里有 agent 的 `{system, tools, messages}` |
| 对比 | `cache-lint --diff a.json b.json` | 前缀稳定性百分比 + 分歧行 | 有两条真实请求，想知道到底丢了多少 |
| 请求日志 | `cache-lint requests.jsonl` | 缓存天花板 + 相邻稳定度中位数 + 最差请求对 | 有日志/抓包，想知道"最多能命中多少" |
| 目录 | `cache-lint ./src` | 文件:行号 + 规则命中 | prompt 是代码拼出来的，想找模式 |
| 标准输入 | `cat prompt.txt \| cache-lint --stdin` | 同快照 | 只有一个 system prompt 文本 |

**快照模式**的 JSON 是请求里参与缓存的那部分：

```json
{
  "name": "support-agent",
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "system": "你是客服助手……",
  "tools": [{ "name": "search_orders", "description": "…", "parameters": { … } }],
  "messages": [{ "role": "user", "content": "我的订单还没到" }]
}
```

也可以直接把从 OpenAI / Anthropic 抓到的请求体喂进来——`src/core/normalize.ts` 会把它
归一化成上面的形状（OpenAI 的 `tools[].function`、Anthropic 的 `tools[].input_schema`、
Responses API 的 `instructions` 都能识别），不用手工改写。

**对比模式**是唯一"实测"而不是"启发式"的模式：它计算两个前缀逐字符的公共长度，再换算成
token。98% 以上视为稳定，不报 `cache/prefix-drift`。

**目录模式**走的是代码扫描：遍历 `.md .txt .ts .js .py .json .yaml .prompt .jinja .go .rs .java`
等文本文件，跳过 `node_modules`、`dist`、`build`、`coverage`、`.git`，单文件上限 1 MB、
最多 500 个文件，报 `文件:行号`。它擅长发现"模板里写了 `new Date()`"、"工具列表来自
`Object.keys()`"这类模式；要确认线上行为，还是用 `--diff`。

### 为什么两条快照不够，日志才能给出天花板

`--diff` 只比较两条请求，结果取决于你挑的那一对：挑到最像的两次会高估，挑到最不像的两次
会低估。而真实的缓存收益由**所有请求共同分享的前缀**决定——只要有一条请求在开头带了自己的
时间戳，所有请求的公共前缀就退到那一行之前。

请求日志模式（`.jsonl` / `.ndjson`，每行一条 OpenAI / Anthropic / AI Ping 请求体，内部
自动归一化）把这件事量化。拿仓库里的 `examples/request-log.jsonl` 跑：

```bash
node dist/cli.js examples/request-log.jsonl
```

结果是 **20 次请求，缓存天花板 12%（33/272 tokens）**，相邻请求稳定度中位数 **13%**，
最差的一对是 **#10**（分叉在第 3 行 `当前时间：2026-12-06 09:19:09`）。三个数字的含义：

- **缓存天花板**：20 条请求逐字节共享的前缀只占 12%。这是硬上限——即使 provider 每次都
  命中，最多也只能省下 12% 的 input；
- **相邻稳定度中位数**：相邻两轮能复用的比例。13% 说明每一轮几乎都在重写整段前缀；
- **worst #N**：最差的一对请求和它的分叉行，直接告诉你是哪一行在捣乱。

一句话区别：`--diff` 回答"这两个请求差多少"，日志模式回答"这批真实流量最多能命中多少"。

## 全部规则

`cache-lint --list-rules` 打印当前构建里的规则清单。目前 12 条：

| id | 严重级 | 一句话 | 怎么修 |
|---|---|---|---|
| [`cache/no-timestamp`](./docs/rules.md#cacheno-timestamp) | error | 前缀里有真实时钟值（ISO 时间、`new Date()`、"当前时间："） | 时间放进用户消息或工具结果 |
| [`cache/no-random-id`](./docs/rules.md#cacheno-random-id) | error | 前缀里有每次调用都变的 ID（uuid、nanoid、session_id） | ID 在缓存前缀之后生成 |
| [`cache/tool-order`](./docs/rules.md#cachetool-order) | warn | 工具定义顺序不固定，或两个工具重名 | 从固定数组序列化，按名字排序 |
| [`cache/prefix-drift`](./docs/rules.md#cacheprefix-drift) | error | 两个真实请求的公共前缀太短（仅 `--diff`） | 按"稳定内容在前、易变内容在后"重排 |
| [`cache/series-instability`](./docs/rules.md#cacheseries-instability) | error | 一批真实请求共享的前缀太少（仅 `.jsonl` 日志） | 找出每轮变化的那一行，挪到共享前缀之后 |
| [`cache/dynamic-context`](./docs/rules.md#cachedynamic-context) | error | 用户/租户/会话值被插值进前缀 | 动态上下文挪到 user turn |
| [`cache/retrieval-in-prefix`](./docs/rules.md#cacheretrieval-in-prefix) | error | RAG 检索片段贴在指令前面 | 指令在前，检索结果进 user 消息 |
| [`cache/unstable-iteration`](./docs/rules.md#cacheunstable-iteration) | warn | 用 `Object.keys` / `Map` / `Set` 无序拼接 prompt 或工具列表 | 固定顺序迭代 |
| [`cache/multi-system-message`](./docs/rules.md#cachemulti-system-message) | warn | 多条 system 消息，或每轮重写 system | 只留一条常量 system |
| [`cache/signed-url`](./docs/rules.md#cachesigned-url) | error | 前缀或工具定义里有签名临时 URL | 运行时再生成 URL |
| [`cost/huge-prefix`](./docs/rules.md#costhuge-prefix) | info | 可缓存前缀超过 8000 tokens | 检查稳定性；抖动代价随前缀规模放大 |
| [`tooling/schema-quality`](./docs/rules.md#toolingschema-quality) | info | 工具 schema 缺描述、参数没有说明 | 补上 description，收敛 required |

严重级按影响判定：`error` 是"每次调用必然破坏"（时间戳、随机 ID、签名 URL），`warn` 是
"很可能但依赖数据"（无序容器、多条 system），`info` 是不直接破坏缓存但值得修（schema 质量、
前缀过大）。每条的触发条件、错误/正确示例、`impactTokens` 算法都在
[docs/rules.md](./docs/rules.md)。

## 成本模型

只算 **input token**。prompt caching 折价的是输入，output 和缓存无关；本工具不估算
output，也不估算重试和延迟——那些是另外的问题。

价格来自 AI Ping 的模型目录（`https://www.aiping.cn/api/v1/models`，快照日期 2026-12-06，
共 132 个模型，单位：人民币 / 百万 token），随包发布，运行时不联网。

```
每次被重复计费的 token = max(各 finding 的 impactTokens)，且不超过可缓存前缀总 token
每次浪费(¥)           = token 数 / 1,000,000 × 模型 input 单价
每月浪费(¥)           = 每次浪费 × callsPerDay × 30
```

以 demo 为例：`501 / 1,000,000 × ¥1 = ¥0.000501`，每天 4000 次是 `¥2.00`，每月 30 天
`¥60.12`。换模型只改单价：

```bash
cache-lint examples/unstable-agent/agent.json --model Qwen3.8-Max   # input ¥12/M
```

`callsPerDay` 的优先级是：`--calls` 参数 > 快照里的 `callsPerDay` > 配置文件 > 默认 1000。
没有线上流量数据时，按你的日活 × 每人每天轮次估一个，这个数字只影响金额，不影响 finding。

## 在 GitHub Action 里用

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
          fail-on: error          # 有 error 就让 CI 红
          model: DeepSeek-V4-Flash
          calls: 4000
          markdown-out: cache-lint-report.md
```

这个 composite action 做三件事：装 Node（不装依赖）、跑 `node dist/cli.js`、把 Markdown
报告追加到 `$GITHUB_STEP_SUMMARY`——所以 job 页面上直接能看到评分和每月浪费金额，PR 里
不用翻日志。

可用的 inputs：

| input | 默认 | 说明 |
|---|---|---|
| `path` | `.` | 要检查的文件或目录 |
| `min-score` | 空 | 低于该分数（0-100）时退出码 1 |
| `fail-on` | `none` | `error` / `warn` / `info` / `none` |
| `model` | 空 | AI Ping 价格表里的模型 id |
| `calls` | 空 | 日均调用次数 |
| `markdown-out` | 空 | 额外把报告写到这个路径 |

`action.yml` 优先运行 checkout 里的 `dist/cli.js`。仓库不提交 `dist/`（见 `.gitignore`），
所以从 git tag 直接引用这个 action 时，它会自动从 npm 安装同版本的包（`npx cache-lint@<version>`，
版本号读自 action 自带的 `package.json`）——两种情况下跑的是同一份代码。

## 配置

在仓库根放一个 `cache-lint.config.json`，命令行参数优先于它：

```json
{
  "model": "DeepSeek-V4-Flash",
  "callsPerDay": 4000,
  "minScore": 80,
  "failOn": "error",
  "locale": "zh",
  "rules": {
    "cache/tool-order": "warn",
    "tooling/schema-quality": "off"
  }
}
```

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `model` | string | `DeepSeek-V4-Flash` | 价格表里的模型 id；未知 id 会回落到默认模型 |
| `callsPerDay` | number | `1000` | 日均调用次数 |
| `minScore` | number | 不启用 | 低于该分数退出 1 |
| `failOn` | string | `none` | 该严重级及以上出现时退出 1 |
| `locale` | `zh` \| `en` | `zh` | 终端报告的标签语言 |
| `rules` | object | `{}` | 逐条规则：`off` 关闭，或改写严重级 |

`--json`、`--markdown`、`--badge`、`--no-color` 也都在 `--help` 里。`--badge` 会写一个
离线的 SVG（不依赖 shields.io 服务），可以直接放进 README。

## 退出码

| 退出码 | 含义 |
|---|---|
| `0` | 没有触发策略（或发现低于阈值） |
| `1` | 策略不通过：`--min-score` 或 `--fail-on` |
| `2` | 用法或 IO 错误（路径不存在、JSON 非法等） |

CI 里只关心 `1`：路径写错是 `2`，不会被误报成"缓存有问题"。

## 局限

写清楚边界比多列几个功能有用：

- **静态扫描不等于运行时证明。** 工具能确定的是"这段文本里有会变的值"，不能确定它在生产
  环境里一定被渲染进前缀。所以代码文件里的 `new Date()` 只报 `warn`、且不计入金额；要
  确认线上行为，用 `--diff` 拿两条真实请求测公共前缀。
- **只算 input。** output、失败重试、缓存 miss 带来的额外延迟都不在本工具的成本模型里。
  它给的是"可证明的重复计费 token"这一项，是个保守下界。
- **目录模式是启发式的。** 它按行匹配模式，不理解数据流；跨文件的 prompt 拼装可能漏报。
  快照和 diff 模式的结论更硬。
- **`callsPerDay` 是你给的假设。** 金额随它线性变化，finding 和评分不随它变化。没有线上
  数据时按"日活 × 每人每天轮次"估，不要把它当成账单。
- **它不替代 provider 的用量明细。** 想知道"已经花了多少"，看 AI Ping 的账本；想知道
  "为什么花得多、改哪一行"，用这个工具。
- **短 prompt 可能本来就没有缓存收益。** 部分厂商对可缓存前缀有最小长度要求（常见是上千
  token 量级），前缀只有几十个 token 时，修不修对账单几乎没有影响。真正值得关心的是
  上千 token 的 system prompt 加工具定义。

## FAQ

**为什么不用 tokenizer？**

为了零依赖、离线、开箱即用。精确 tokenizer（tiktoken、sentencepiece）是几 MB 的二进制或
wasm，还要为每个模型选对版本；而本工具要回答的是"这段前缀稳不稳定"，不是"账单精确到个位"。
`src/core/tokenize.ts` 的估算是：CJK 字符按 1 token、其余按 1/4 字符、向上取整，误差大约
10–15%。这个误差不会改变"第 3 行的时间戳破坏了后面 501 个 token"这个结论，也不会改变
"要不要修"的决定。如果你需要精确到 token 的账单，用 AI Ping 的用量明细；这里只做方向判断。

**支持哪些模型？价格表怎么更新？**

内置 AI Ping 模型目录的快照：132 个模型、单位人民币/百万 token、快照日期 2026-12-06，
随包发布，运行时不联网。默认 `DeepSeek-V4-Flash`；用 `--model <id>` 或配置文件的 `model`
切换，模型 id 大小写不敏感，支持子串匹配（`--model deepseek-v4-pro` 也能命中），完全未知
的 id 会回落到默认模型，并在报告里显示实际使用的模型。价格表的字段和刷新步骤写在
[docs/architecture.md](./docs/architecture.md#adding-a-model-price)。

**和 ATM、LangFuse 的区别？**

- **ATM（AI Ping 官方的 Agent Token Manager）** 是账本：本地网关把调用记下来，告诉你已经
  花了多少、花在哪个模型。它回答"我花了多少"。
- **LangFuse / Helicone 这类可观测平台** 是上线后的观测：trace、延迟、每次调用的成本和
  命中情况。它回答"刚才那几次发生了什么"。
- **cache-lint** 是体检：在读代码和 prompt 的阶段，回答"**为什么**你的缓存会失效、改哪一行
  能修、修完每月省多少"。不需要接 SDK、不需要代理、不需要 API key，也不需要先有流量。

账本和观测都告诉你"漏了"，体检告诉你"哪里漏、怎么补"。三者不冲突。

**会不会上传我的 prompt？**

不会。零运行时依赖、无网络请求、无遥测；所有计算都在本地进程里完成。价格表是打包进来的
JSON 快照，不联网刷新。唯一的例外是你主动分享输出：`--json` / `--markdown` 里会带每条例
finding 的原文片段（最多 160 字符），贴到公开 PR 或 issue 前自己过一眼。

**评分是怎么算的？为什么不是"缓存命中率"？**

评分是扣分制：每条规则只扣一次，按它出现的最高严重级扣分——error 24、warn 9、info 3，
100 分往下扣；90 分以上 A、75 以上 B、60 以上 C、40 以上 D、其余 F。另外**只要出现任何
error 级 finding，等级就封顶在 C**（分数不变）：一个每次都 miss 缓存的前缀，不该因为只踩了
一条规则就被读成"B，还行"。比如 `examples/real-world/rag-bot.json` 是 76 分，但等级是 C，
因为它每条请求都会重写前缀。

评分不是命中率：命中率取决于 provider 的实现和你的请求分布，静态分析无法知道；能确定的是
"这段前缀里有多少 token 因为你的写法而无法复用"，那由 `impactTokens` 和金额表达。真实
命中率请用 `--diff` 测：两个请求的公共前缀占比就是上限。

## 路线图

- **0.2**：真实流量采样——从抓包导出的请求序列批量算稳定性分布，而不只是两两 diff；
  补 Python / Go 的 prompt 拼接模式（现在只有 JS/TS 的代码规则更细）。
- **0.3**：价格表刷新命令（对齐 AI Ping 目录的最新价格）、同一条 prompt 在多个模型上的
  月度成本对比。
- **持续**：规则靠社区补（每条规则 = 一个文件 + 两个测试，见
  [CONTRIBUTING.md](./CONTRIBUTING.md)）、pre-commit / VS Code 集成。

## 开发

```bash
npm run build      # node scripts/build.mjs（tsc + 拷贝 prices.json，不依赖 npm bin）
npm test           # node scripts/build.mjs && node --test
npm run demo       # 跑 examples/unstable-agent
npm run verify:pack
```

架构、如何写一条新规则、如何加模型价格见 [docs/architecture.md](./docs/architecture.md)。
MIT License。
