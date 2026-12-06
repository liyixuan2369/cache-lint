#!/usr/bin/env bash
# 3-minute demo of cache-lint. Run: bash scripts/demo.sh
set -uo pipefail
cd "$(dirname "$0")/.."
export NO_COLOR=1
CLI="node dist/cli.js"

section() { printf '\n\033[1m━━━ %s ━━━\033[0m\n\n' "$1"; }

section "1 · 体检一份会「每轮都变」的 prompt"
$CLI examples/before-fix.json

section "2 · 把会变的东西移出前缀，再体检一次（同一个 agent）"
$CLI examples/after-fix.json | sed -n '1,8p'
$CLI examples/after-fix.json | grep -A2 "预估浪费" || echo "  预估浪费  ¥0.00 / 每月"

section "3 · 抓两次真实请求，直接量出稳定的前缀到底有多长"
$CLI --diff examples/diff/before.json examples/diff/after.json | sed -n '1,14p'

section "4 · 有线上日志就更好：20 条请求，算缓存天花板"
$CLI examples/request-log.jsonl | sed -n '1,12p'

section "5 · 接进 CI：Markdown 报告 + 非零退出码"
$CLI examples/before-fix.json --markdown --fail-on error > /tmp/cache-lint-report.md
echo "exit code: $?  (有 error → 1，CI 会红)"
sed -n '1,12p' /tmp/cache-lint-report.md

section "6 · 生成 README 徽章"
$CLI examples/after-fix.json --badge /tmp/cache-lint-badge.svg > /dev/null
printf '  写入 /tmp/cache-lint-badge.svg：'
/usr/bin/head -c 140 /tmp/cache-lint-badge.svg; echo ' …'

section "7 · 浏览器里试（无需安装）"
echo '  python3 -m http.server --directory web 8898   →   http://127.0.0.1:8898/'
echo
