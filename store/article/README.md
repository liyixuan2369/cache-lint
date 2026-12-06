# 内容专区投稿包

这是把 `scripts/demo.sh` 的真实输出整理成的图文稿，可直接贴到 AI Ping 内容专区（或公众号/掘金/知乎）。

## 文件

| 文件 | 用途 |
|---|---|
| `article.md` | 文稿源（Markdown，图片用相对路径引用） |
| `article.html` | 排版好的单页（打开浏览器预览；也可以整页复制粘贴到富文本编辑器） |
| `images/fig-*.png` | 6 张配图，按文中出现顺序编号 |
| `images/cover.png` | 封面图（2496×1356 / 2x，适合公众号、专栏头图、OG image） |
| `build.mjs` | `article.md` → `article.html` 的渲染脚本（零依赖，`node store/article/build.mjs`） |

## 发布前要做的两件事

1. **填两个链接**：把 `article.md` 里的 `【仓库地址】`、`【试用页地址】` 换成你的真实地址，再跑一次
   `node store/article/build.mjs`。
2. **上传图片**：内容专区通常需要单独上传图片再插入。按下面的顺序传，和图注一一对应：

| # | 文件 | 图注（可直接用作 alt） |
|---|---|---|
| 1 | `images/fig-concept.png` | prefix caching 只认从头开始逐字节相同 |
| 2 | `images/fig-web.png` | 体检结果：46 分 D，每月多付 ¥60.12 |
| 3 | `images/fig-after.png` | 改完之后：94 分 A，每月浪费 ¥0 |
| 4 | `images/fig-diff.png` | 两次请求对比：前缀只有 6% 是稳定的 |
| 5 | `images/fig-log.png` | 20 条真实日志：缓存天花板 12% |
| 6 | `images/fig-corpus.png` | 公开语料扫描：29.5% 命中 |

> `fig-web.png` 在文中出现两次（"体检结果"和"浏览器试用页"），上传平台若不允许同名图，
> 第二次插入时复用同一张即可，不必再传。

## 封面

`images/cover.png` 是 2:1 左右的横版封面（正文标题 + 46→94 的对比）。公众号用 2.35:1 时可直接裁上下边，
内容专区头图通常 16:9，可让封面居中裁切。

## 备选标题

1. 我只改了一个 agent 的 5 行 prompt，每月 input 账单少了一截（当前使用）
2. 缓存命中不了，不怪模型：一个客服 agent 的 prompt 体检
3. 你的 Agent 每个月在白烧钱：prefix caching 的两个反直觉事实

## 发布后可以补的钩子

- 文末加一句「想要我扫你的 agent？把 system prompt 脱敏后贴到试用页」——试用页是纯前端，天然没有数据顾虑；
- 评论区置顶一份"最常见的 5 种坏味道"清单；
- 如果内容专区支持外链，仓库和试用页各放一次（正文一次、文末一次）。

## 数据可复现性

文中所有数字都来自仓库内示例，任何人可以跑出来：

```bash
node dist/cli.js examples/before-fix.json     # 46 分 / D / ¥60.12
node dist/cli.js examples/after-fix.json      # 94 分 / A / ¥0
node dist/cli.js --diff examples/diff/before.json examples/diff/after.json   # 6%
node dist/cli.js examples/request-log.jsonl   # 缓存天花板 12%
node scripts/bench-corpus.mjs <corpus-dir>    # 464 份 / 29.5%
```
