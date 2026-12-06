# cache-lint — 交付说明

> 交付时间：2026-12-06 04:00 (Asia/Shanghai) · 仓库：`/home/user/cache-lint` · 版本 0.1.0 · MIT

## 一句话

**cache-lint 找出你 prompt 前缀里"每轮都在变"的那几行，算出它每月多烧多少钱。**

Agent 的 prompt 通常是「一大段不变的系统提示 + 工具定义 + 当轮用户消息」。prefix caching
只缓存**从第一个字节开始、逐字节相同**的连续前缀。所以 system prompt 第 3 行的一句
`当前时间：2026-12-06 01:52:33`，会让它后面**全部** token 每轮按全价重算——账单上看不到这一项，
只是 input 用量悄悄变高。

## 交付状态（2026-12-06 09:15）

| 项 | 状态 |
|---|---|
| 代码 / 构建 | ✅ 完成，`tsc` 严格模式 0 error |
| 测试 | ✅ **183 / 183 通过**（unit + integration + CLI e2e + pack + web） |
| npm 包 | ✅ `npm pack` 66 KB，解包安装后 CLI/库均可用（`scripts/verify-pack.sh` PASS） |
| Web 试用页 | ✅ 纯前端、零网络，截图 `web/demo-screenshot.png` |
| 文档 | ✅ 中英 README + 规则详解 + 架构 + Quickstart + 投稿草稿 + CHANGELOG/SECURITY/CONTRIBUTING |
| 上架物料 | ✅ `store/` 图标 + listing 文案 + **3 张 1400×900 截图** |
| 真实语料基准 | ✅ `bench/corpus-2026-12.json`（1982 文件 / 464 份提示词 / 29.5% 命中） |
| npm 包名 | ✅ `cache-lint` 在 npm 上**未被占用**（`npm view cache-lint` → 404），可直接 `npm publish` |
| git | ✅ 已初始化并提交（MIT，98+ 文件） |

## 30 秒看到效果

```bash
cd /home/user/cache-lint
node scripts/build.mjs                       # 已构建过；改了源码才需要
node dist/cli.js examples/unstable-agent/agent.json
```

预期输出（真实运行结果）：

```
cache-lint v0.1.0  ·  examples/unstable-agent/agent.json
────────────────────────────────────────────────────────────────
  评分  46/100   █████████░░░░░░░░░░░   D
  4 error · 0 warn · 3 info · 4 rules

  问题 (7)
  ✖ Timestamp injected into the cacheable prefix [cache/no-timestamp]
    system:3:6
    ISO datetime literal found in the prefix — it changes between calls and breaks the cache.
    > 当前时间：2026-12-06 01:52:33
    ≈ 501 tokens/call at risk
    → Move volatile values out of the cached prefix …

  预估浪费  ¥60.12 / 每月  · 每天 ¥2.00  · 每次 ¥0.0005
  501 每次调用被重复计费的 token × 日均调用 4000 × 模型 DeepSeek-V4-Flash (¥1/M input)
```

对照示例 `examples/stable-agent/agent.json`（把动态值移出前缀）是 **100/100 A，0 问题**。

## 三种用法

| 场景 | 命令 |
|---|---|
| 扫一份 agent 配置 / 抓下来的请求 | `cache-lint agent.json`（自动识别 OpenAI / Anthropic / AI Ping 三种 payload 形状） |
| 量出两次真实请求的公共前缀 | `cache-lint --diff before.json after.json` |
| 扫代码目录找反模式 | `cache-lint ./src`（`Math.random()` 进 prompt、无序遍历拼工具定义…） |
| 吃真实请求日志，算缓存天花板 | `cache-lint requests.jsonl`（每行一条 OpenAI/Anthropic/AI Ping 请求，≥2 条即可） |
| CI 门禁 | `cache-lint . --markdown --fail-on error`（GitHub Action 见 `action.yml`） |
| 契约化输出 | `--json` / `--markdown` / `--badge out.svg` |
| 浏览器里试 | `python3 -m http.server --directory web 8898` → `http://127.0.0.1:8898/` |

## 交付物

```
cache-lint/
├── src/                        # TypeScript 源码（零运行时依赖，Node ≥20）
│   ├── core/                   # 类型 / 加载器 / 归一化 / 前缀数学 / 评分 / 引擎
│   ├── rules/                  # 12 条规则（10 cache + 1 cost + 1 tooling）
│   ├── cost/                   # AI Ping 132 个模型价格表 + 成本模型
│   ├── report/                 # terminal / markdown / json / svg badge 四种渲染
│   ├── cli.ts  index.ts  browser.ts
├── web/                        # 纯前端试用页（单文件 bundle，零网络，可 file:// 打开）
├── examples/                   # 5 个场景 + 2 种 provider payload + diff 对照
├── test/                       # 175 个测试（unit / integration / e2e / pack / web）
├── scripts/                    # build / build-web / verify-pack / verify-all / bench-corpus / readme 注入
├── docs/                       # rules.md · architecture.md · quickstart.md · launch.md（投稿草稿）
├── bench/                      # 真实语料基准结果 + 方法说明
├── store/                      # AgentStore 上架物料（图标 / listing / 截图）
├── action.yml                  # GitHub Action（composite）
├── .github/workflows/ci.yml    # Node 20/22/24 矩阵
└── README.md / README.zh-CN.md / LICENSE / CHANGELOG / CONTRIBUTING / SECURITY
```

## 验证结果（全部真实跑过，可复现）

一条命令复跑全部：

```bash
bash scripts/verify-all.sh
```

| # | 检查项 | 结果 |
|---|---|---|
| 1 | `tsc` 严格模式构建 | ✅ 0 error（`strict` + `noUncheckedIndexedAccess`） |
| 2 | 类型检查（src） | ✅ 0 error |
| 3 | `node --test` 全量测试 | ✅ **183 / 183 通过**（约 2s） |
| 4 | CLI 冒烟（6 种输出形态） | ✅ terminal / json / markdown / badge / diff / stdin |
| 5 | OpenAI + Anthropic 两种真实 payload | ✅ 自动归一化后正常分析 |
| 6 | `npm pack` → 解包 → 安装 → 运行 | ✅ 打包 66 KB，`--version` / `--list-rules` / 示例 / 库导入全通 |
| 7 | Web bundle | ✅ 73 KB IIFE，esbuild 0.25.12 |
| 8 | README demo 与真实输出一致 | ✅ `scripts/update-readme-demo.mjs --check` |

**测试分布**：core 20 · cost 16 · report 20 · rules 78 · cli e2e 35 · web 4 · pack 1 · registry/集成 1。

## 我在真实语料上测到的东西

用 `scripts/bench-corpus.mjs` 扫了公开存档里的 Agent 系统提示词（4 个公开仓库，2184 个文件）：

| 口径 | 文件数 | 有任意 finding | 会让缓存失效（cache 规则 error/warn） |
|---|---|---|---|
| 判定为系统提示词文本 | **464** | 183（39.4%） | **137（29.5%）** |
| 全库 .md/.txt | 1982 | 244（12.3%） | — |

- 命中文件里，被标为"每轮重算"的 token 占其总量 **52.3%**；
- prompt token 中位数 1590；规则分布：no-timestamp 156 · huge-prefix 106 · dynamic-context 93 · **retrieval-in-prefix 35** · no-random-id 25 · tool-order 4；
- 结果与复现方法存在 `bench/corpus-2026-12.json` 与 `bench/README.md`。

> 口径声明：这是对 prompt 文本的**静态扫描**，检测"是否包含会让前缀逐请求变化的写法"，
> 不是实测缓存命中率（那需要同一 Agent 的两次真实请求）。详见 `bench/README.md` 的 caveats。

## 怎么把它发到 AI Ping 社区

`store/listing.md` 里是可直接粘贴的上架文案（标题 / 摘要 / 详情 markdown / 标签 / 截图清单 / 发布步骤）。
四步：

1. **部署 web/**（任意静态托管）→ 拿到 `visitUrl`；
2. 登录 agstore.aiping.cn → 发布 Agent → 填字段 → 提交审核（平台人工审核）；
3. 发邮件 `aiping@qingcheng.ai` 走 BD，说明这是给 AI Ping 用户做的开源工具；
4. 内容专区投稿：`docs/launch.md` 已备好（含 3 个标题、实测数字、口径说明）。

差异化点：195 个 listing 里**没有一个能在站内试用**，而 cache-lint 的 web 页是纯前端、
点开即可跑，是唯一"站内可用"的形态。

## 请求日志模式（0.2 增量）

两条快照只能告诉我们"这两次差在哪"，回答不了"我的缓存上限是多少"。给一份请求日志就能：

```bash
node dist/cli.js examples/request-log.jsonl
# 请求日志  20 次请求  ·  缓存天花板 12%  (33/272 tokens)
# 相邻稳定度中位 13%  ·  worst #10 (当前时间：2026-12-06 09:19:09)
# 评分 25/100 F · 7 error · 8 findings
```

口径：所有请求**共同**的前缀才是永远可缓存的部分（天花板）；相邻请求的稳定度中位数说明波动有多大。
JSON 输出里是一个 `series` 对象（`requests / commonTokens / maxTokens / ceiling / medianStability /
minStability / worstPair / stabilityByRequest`）。

## 已知限制（诚实版）

1. **token 是估算**：按「CJK 1 token/字、其余 4 字符/token」折算，误差约 ±10-15%，不影响"要不要修"的判断，但不要把金额当账单。
2. **静态扫描不是实测**：能识别"看起来每轮会变"的写法（时间戳、占位符、随机 ID、检索片段），识别不了运行时才注入的变量（比如从数据库读出来再拼进 prompt 的字符串）。
3. **代码模式是启发式**：`cache-lint ./src` 依赖正则与窗口匹配，会有漏报；manifest/快照模式的精度高得多。
4. **价格表快照**：内置 AI Ping 2026-12-06 的 132 个模型价格，价格变了要更新 `src/cost/prices.json`（`--model` 可覆盖）。
5. **评分是摘要不是判决**：等级已加"有 error 就封顶 C"，但 score 只是规则加权，真正的判决是金额。

## 如果继续做（路线）

- `cache-lint --fix`：把可自动迁移的动态段（时间、trace id）改写进 user message 的 codemod；
- 采样器：真正发两次请求读 `usage.cached_tokens`，把"静态推断"升级成"实测命中率"；
- `provider-drift` 周报：同一批任务跑遍 AI Ping 各服务商，出"同名模型本周谁退化了"；
- badge 托管服务：`![](https://cache-lint.dev/badge/<repo>.svg)` 现算现出。

---

## 交付清单

| 文件 | 说明 |
|---|---|
| `README.zh-CN.md` / `README.md` | 主文档（中/英），含真实 demo 输出与 11 条规则表 |
| `docs/rules.md` | 11 条规则逐条详解（症状 / 为什么破坏缓存 / 错误与正确示例 / 如何关闭） |
| `docs/architecture.md` | 数据流与"如何新增一条规则"（含模板） |
| `docs/quickstart.md` | 3 个场景的分步操作 |
| `docs/launch.md` | 内容专区投稿草稿（真实数字已回填） |
| `web/index.html` | 浏览器试用页（截图 `web/demo-screenshot.png`） |
| `store/listing.md` | AgentStore 上架物料与发布步骤 |
| `bench/corpus-2026-12.json` | 真实语料基准结果（可复现） |
| `store/screenshot-1.png` | Web 试用页（46/D、¥60.12、501 tokens） |
| `store/screenshot-2.png` | 终端报告（真实 CLI 输出） |
| `store/screenshot-3.png` | `--diff` 模式（前缀稳定性 6%、22/F） |
| `DELIVERY.md` | 本文件：交付说明与验证记录 |
| `scripts/verify-all.sh` | 一条命令跑完 8 项验证 |
