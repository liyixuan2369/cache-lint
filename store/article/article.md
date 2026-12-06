# 我只改了一个 agent 的 5 行 prompt，每月 input 账单少了一截

> 一个关于 prefix caching 的小实验：同一个 agent，只把「会变的东西」从 system prompt 挪进用户消息，
> 体检分数从 46 分（D）变成 94 分（A），预估浪费从 ¥60.12/月 变成 ¥0。
> 工具开源，命令都在文里，装完可复现。

---

## 先说结论

很多人以为 prompt 缓存的命中率取决于模型厂商，其实它取决于你的 prompt 怎么写。

模型厂商的 prefix caching 规则只有一句：**只缓存从第一个字节开始、逐字节完全相同的连续前缀**。
没有"部分命中"，只有"从头命中"。所以只要你在 system prompt 第 3 行写一句 `当前时间：2026-12-06 01:52:33`，
这一行之后的所有内容——包括后面几百个 token 的工具定义——每轮都要按全价重新计费。

账单上不会标红这一项，它只会让 input 用量悄悄变高。

---

## 为什么会在第 3 行就断掉

![prefix caching 只认从头开始逐字节相同](images/fig-concept.png)

同一个 agent 连发两次请求，除了时间和会话 ID，其余内容一字不改。但因为在第 3 行分叉了，
**可复用的部分只有最前面那几十个 token**，后面整段（系统提示后半 + 工具定义）每次都重算。

直观的后果：前缀 531 个 token，只有前 34 个是稳定的。你以为多花了 20 个 token，实际上多花了 500 个。

---

## 实测一：一个"正常书写"的客服 agent

这是一个很典型的跨境电商客服 agent：system prompt 里写了当前时间、会话 ID、请求 ID、用户信息，
后面跟三个工具定义（查订单、查物流、创建退款），日均 4000 次调用。

![体检结果：46 分 D，每月多付 ¥60.12](images/fig-web.png)

体检报告里有三样东西：

- **501 tokens/call**：从第 3 行时间戳到 prompt 结尾，共 501 个 token 每次都按全价重算；
- **¥60.12 / 月**：501 tokens × 日均 4000 次 × 30 天 × DeepSeek-V4-Flash 输入价 ¥1/百万 token；
- **46 分 / D**：4 条 error。评分按规则去重扣分，不是按出现次数。

明细长这样：

```
✖ 时间戳写进了可缓存前缀 [cache/no-timestamp]        system:3:6
  > 当前时间：2026-12-06 01:52:33            ≈ 501 tokens/call
✖ 每次请求的用户/租户上下文混进了前缀 [cache/dynamic-context]  system:4:7
  > 会话 ID：{{session_id}}                  ≈ 496 tokens/call
✖ …                                          system:5:7  > 请求 ID  ≈ 488 tokens/call
✖ …                                          system:6:16 > 用户/租户 ≈ 481 tokens/call
```

注意每条 finding 的 `≈ N tokens/call`：**它不是"这一行有多少 token"，而是"这一行让后面多少 token 失效"**。
所以时间戳那一条是 501，而不是 12。

---

## 实测二：把 5 行动态值挪进用户消息

改动只有三处，业务逻辑一个字没动：

1. 从 system prompt 里删掉那 5 行（当前时间、会话 ID、请求 ID、用户身份、追踪号）；
2. 加一句「当前时间、会话 ID、请求 ID、用户身份会在用户消息中提供，请不要假设」；
3. 把这 5 个值挪到第一条 user 消息开头。

![改完之后：94 分 A，每月浪费 ¥0](images/fig-after.png)

**46 分 / D、¥60.12 一月 → 94 分 / A、¥0。**
剩下 3 条是 info 级（工具定义顺序、schema 描述），不影响缓存，可以慢慢改。

同一个模型、同样的工具、同样的业务，只是把"会变的东西"从「前缀里」挪到了「前缀之后」。

---

## 实测三：抓两次真实请求，直接量出稳定前缀

如果你手上有真实的请求 payload（OpenAI / Anthropic / AI Ping 格式都行），可以不用推理，直接测：

```bash
cache-lint --diff request-1.json request-2.json
```

![两次请求对比：前缀只有 6% 是稳定的](images/fig-diff.png)

两条请求只差 1 秒和 1 个 trace id，公共前缀只剩 **6%**（34/531 tokens），分歧出现在第 3 行。

---

## 实测四：有线上日志就更好，能算出"缓存天花板"

两条快照只能告诉你"这两次差在哪"，回答不了"我这套流量最多能命中多少"。给一份请求日志（每行一条请求体）就行：

```bash
cache-lint requests.jsonl
```

![20 条真实日志：缓存天花板 12%](images/fig-log.png)

20 条请求、缓存天花板 **12%**、相邻请求稳定度中位 13%。
意思是：**即使 provider 完全配合、你的代码一行不改，也只有 12% 的 token 有资格命中缓存**，
剩下 88% 永远在按全价跑。这种 workload 光靠"换更便宜的模型"是救不回来的。

---

## 这不是个别现象

我拿公开存档里的 Agent 系统提示词跑了一遍静态扫描（4 个公开仓库、1982 个 markdown/txt 文件，
其中 464 份可以判定为系统提示词文本）：

![公开语料扫描：29.5% 命中](images/fig-corpus.png)

- 464 份里 **137 份（29.5%）** 至少含有一处「会让前缀每轮变化」的写法；
- 剩下七成没有这类问题——所以这既不是普遍灾难，也绝不是个别案例；
- 命中最多的是时间戳（156 处），其次是大前缀、动态上下文、RAG 检索片段（35 处）、随机 ID。

口径要说清楚：这是**静态扫描**，检测的是"文本里是否存在会让前缀逐请求变化的写法"，
不是实测缓存命中率（那需要同一 Agent 的真实请求）。存档里有些日期是历史文本，静态扫描会误报，
这是这套方法刻意接受的代价。

---

## 三种自查方式

| 场景 | 命令 |
|---|---|
| 手上有一份 agent 配置 / 请求快照 | `cache-lint agent.json` |
| 有两次真实请求 | `cache-lint --diff a.json b.json` |
| 有线上日志 | `cache-lint requests.jsonl` |
| 想在 CI 里拦住 | `cache-lint . --markdown --fail-on error` |

也可以完全不安装，在浏览器里贴 prompt 直接看：

![浏览器试用页：纯前端，不上传任何内容](images/fig-web.png)

（纯前端计算，prompt 不出你的浏览器；价格表内置 AI Ping 132 个模型的输入单价。）

---

## 工具信息

- 项目名：**cache-lint**（开源，MIT）
- 仓库：**https://github.com/liyixuan2369/cache-lint**
- 在线试用（纯前端，不上传 prompt）：**https://liyixuan2369.github.io/cache-lint/**
- 形态：零依赖 Node CLI（Node ≥ 20）+ 浏览器试用页 + GitHub Action
- 能力：12 条规则，覆盖时间戳、动态上下文、签名 URL、无序迭代、多 system 消息、RAG 检索片段、
  超大前缀、工具 schema 质量；输出评分 / 每条例子的 token 影响 / 月度金额 / SVG 徽章
- 它只做诊断，不代理请求、不上传任何 prompt、不需要 API key

一条命令看效果：

```bash
npx cache-lint ./agent.json
```

如果你的 agent 也在 system prompt 里写了时间、会话 ID、用户信息，
把它挪到用户消息里，再跑一次——大概率你会看到和上面一样的数字。

---

*附：本文所有数字都可用仓库内示例复现（`examples/before-fix.json` → `examples/after-fix.json`、
`examples/diff/`、`examples/request-log.jsonl`），语料扫描脚本为 `scripts/bench-corpus.mjs`。*
