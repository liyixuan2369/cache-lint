# AgentStore 上架物料 · cache-lint

> 按 agstore.aiping.cn 的「发布 Agent」表单要求准备。字段名与限制来自实际表单探测：
> 标题 / 摘要(10–2000 字) / 详情 markdown(≥10 字, ≤63000) / 图标 / 1–5 张截图 / 访问链接 / 标签。

## 基础字段

| 字段 | 值 |
|---|---|
| 标题 | **cache-lint · Prompt 缓存体检** |
| 一句话 | 扫出你 prompt 里"每次都变"的地方，算出每月白花多少钱。 |
| 标签 | 编程开发、AI通用、企业服务 |
| 访问链接 | `https://<你的部署域名>/`（先部署 `web/` 静态页；本地可 `python3 -m http.server --directory web 8899`） |
| 图标 | `store/icon.svg`（512×512，深色底 + 绿色进度环） |
| 截图 | `store/screenshot-1.png`（Web 试用页）、`screenshot-2.png`（终端报告）、`screenshot-3.png`（两次请求的 diff） |

## 摘要（≤2000 字，可直接粘）

```
你的 Agent 每次调用都在为同一段 prompt 重复付费——只要它每次有一点点不一样。

cache-lint 是一个开源的 Prompt 缓存体检工具：给它一份 system prompt 或一个请求快照，
它会扫出里面让前缀缓存失效的"抖动源"（当前时间、请求 ID、会话 ID、动态用户信息、
无序拼接的工具定义、临时签名 URL、RAG 检索片段……），并把它们换算成钱：

    评分 46/100（D）· 每次调用浪费 501 token ≈ ¥60.12/月（4,000 次/天，DeepSeek-V4-Flash）

支持三种用法：一条命令扫快照（cache-lint agent.json）、对比两次真实请求测出稳定前缀
（--diff before.json after.json）、在 CI 里作为门禁（GitHub Action）。价格表内置 AI Ping
132 个模型的输入单价，可直接换算成人民币。

全部在本地运行，不上传任何 prompt。零运行时依赖，Node ≥ 20。
附带一个纯前端试用页：粘贴 prompt 就能看到报告，不用装任何东西。
```

## 详情页正文（markdown，可直接粘）

```markdown
## 它解决什么问题

Prompt 缓存（prefix caching）的规则很简单：**只有从头开始完全一致的前缀才能命中缓存**。
所以 agent 里最常见的三个写法，会让缓存永远命中不了：

1. system prompt 里写"当前时间：2026-12-06 01:52:33"
2. 把 `{{session_id}}` / `{{request_id}}` 拼进 system
3. 工具定义从 `Object.keys()` 或 `Map` 里遍历出来，顺序不稳定

一个落在第 3 行的变量，会让它后面 **所有** token 都按全价重算。你以为只多花了 20 个 token，
实际上多花了 500 个。

## 它输出什么

- 一份评分（0-100 + A/B/C/D/F）
- 每条问题的位置（文件:行:列）、严重级、修复建议
- 每条问题"让多少 token 变成不可缓存"
- 月度浪费金额（按 AI Ping 价格表 × 你的日均调用量）

## 三种用法

- `cache-lint agent.json`：扫一个快照
- `cache-lint --diff before.json after.json`：抓两次真实请求，直接测出稳定前缀比例
- `cache-lint ./src`：扫代码目录，找 `Math.random()` 进 prompt、无序遍历拼工具等模式
- `npx cache-lint --json` / `--markdown` / `--badge badge.svg`：接进 CI 与 README

## 不上传任何东西

纯本地静态分析 + 一次本地采样，没有服务端，没有遥测。
```

## 截图（已产出，1400×900）

1. `store/screenshot-1.png` — Web 试用页：46 分 / D / ¥60.12 / 501 tokens
2. `store/screenshot-2.png` — 终端报告（真实 CLI 输出）
3. `store/screenshot-3.png` — `--diff` 模式：前缀稳定性 6%，22 分 / F

## 发布步骤

1. 部署 `web/`（任意静态托管：GitHub Pages / Vercel / 对象存储 / `python3 -m http.server`）
2. 登录 agstore.aiping.cn → 个人中心 → 发布 Agent（需中央账号 SSO）
3. 填上面字段 → 提交审核（平台人工审核，`isApproved` 通过后出现在「应用专区」）
4. 同时发邮件 `aiping@qingcheng.ai` 走 BD，说明这是给 AI Ping 用户做的开源工具，可配合内容专区教程
5. 外链加 UTM：`?utm_source=agstore&utm_medium=listing`，方便以后看有没有人点
