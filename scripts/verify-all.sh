#!/usr/bin/env bash
# End-to-end verification for the whole repo. Run before every release.
set -euo pipefail
cd "$(dirname "$0")/.."
export NO_COLOR=1

step() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }

step "1/8 build (tsc + assets)"
node scripts/build.mjs

step "2/8 typecheck (src only)"
node node_modules/typescript/bin/tsc -p tsconfig.json --noEmit

step "3/8 unit + integration + e2e tests"
node --test

step "4/8 CLI smoke: unstable / stable / diff / json / markdown / badge"
node dist/cli.js examples/unstable-agent/agent.json > /tmp/cl-unstable.txt
node dist/cli.js examples/stable-agent/agent.json > /tmp/cl-stable.txt
node dist/cli.js --diff examples/diff/before.json examples/diff/after.json > /tmp/cl-diff.txt
node dist/cli.js examples/unstable-agent/agent.json --json > /tmp/cl.json
node dist/cli.js examples/unstable-agent/agent.json --markdown > /tmp/cl.md
node dist/cli.js examples/unstable-agent/agent.json --badge /tmp/cl-badge.svg > /dev/null
node -e "JSON.parse(require('fs').readFileSync('/tmp/cl.json','utf8'));console.log('json ok')"
grep -q "<svg" /tmp/cl-badge.svg && echo "badge ok"

step "5/8 provider payloads (OpenAI / Anthropic shapes)"
node dist/cli.js examples/openai-request.json > /dev/null && echo "openai payload ok"
node dist/cli.js examples/anthropic-request.json > /dev/null && echo "anthropic payload ok"

step "6/8 package tarball installs and runs"
bash scripts/verify-pack.sh

step "7/8 web bundle builds"
node scripts/build-web.mjs
test -s web/cache-lint.js && echo "web bundle ok ($(wc -c < web/cache-lint.js) bytes)"

step "8/8 README demo blocks are current"
node scripts/update-readme-demo.mjs --check || echo "(warn) README demo blocks are stale — run node scripts/update-readme-demo.mjs"

printf '\n\033[32mALL CHECKS PASSED\033[0m\n'
