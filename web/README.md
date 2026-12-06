# cache-lint · 浏览器试玩页

一个**纯前端、零网络**的 cache-lint 试用页：贴进 system prompt 和工具定义，直接在浏览器里算出
「前缀里哪一段每次调用都在变 → 有多少 token 被重复计费 → 一个月多付多少钱」。

没有后端、没有埋点、不发任何请求。打开页面后所有计算都在本机完成，贴进去的内容不会离开浏览器。

## 打开方式

最简单：直接双击 `index.html`（`file://` 也能跑，脚本是普通 `<script>`，不是 ES module）。

想在本地起个静态服务（方便手机/局域网看）：

```bash
cd web
python3 -m http.server 8000
# 打开 http://127.0.0.1:8000/
```

## 重新打包

页面用的引擎是 `src/browser.ts` 打出来的单文件 IIFE，由 esbuild 完成：

```bash
npm run build:web          # 等价于 node scripts/build-web.mjs
```

产物是 `web/cache-lint.js`，暴露 `window.__CacheLint`（同时也有 `window.CacheLint`）。
**改了 `src/` 之后要重跑一次**，否则页面里还是旧引擎：

```bash
node scripts/build.mjs && node scripts/build-web.mjs
```

`scripts/build-web.mjs` 里没有 `try/catch` 兜底：esbuild 缺失时会打印安装提示并以退出码 1 结束，
不会悄悄产出一个空 bundle。bundle 故意不压缩，方便打开页面的人自己读，验证「全部在本地计算」。

## 文件

| 文件 | 说明 |
|---|---|
| `index.html` | 单页结构（深色主题，左输入右结果，<900px 单列） |
| `style.css` | 手写样式，无 CDN、无外部字体，只用系统字体栈 |
| `app.js` | 纯 DOM 渲染：读表单 → 调 `__CacheLint.lintText()` → 画分数环 / 金额 / findings |
| `cache-lint.js` | **构建产物**，不要手改 |
| `demo-screenshot.png` | 1400×900 首屏截图 |
| `README.md` | 本文件 |

## 页面上的数据

- 反面示例：`examples/unstable-agent/agent.json` 原样（system 里带时钟、会话 ID、请求 ID、租户号、追踪号）。
- 正面示例：同一段 prompt 的修正版 —— 把会变的东西全部移出缓存前缀，工具按名字排序。
- 模型价目：取自 `src/cost/prices.json`（AI Ping 输入价，元 / 百万 tokens），页面只放了三个常用模型。
- 分数、金额、findings 全部来自 `dist/` 里同一套 core，和 `node dist/cli.js examples/unstable-agent/agent.json`
  的结论一致。token 数是估算值（中文约 1 token/字，英文约 4 字符/token），用来看量级，不替代真实账单。

## 已知限制

- 不支持 `--diff` 场景（前缀漂移需要两份快照），规则 `cache/prefix-drift` 只在 CLI 里触发。
- 浏览器版只吃 `system` + `tools`；会话里的 `messages` 不参与计算（CLI 会算进去）。
- 规则引擎输出的英文原文在页面里被翻译成了中文说明；遇到没收录的 `ruleId` 会退回显示引擎原话。
