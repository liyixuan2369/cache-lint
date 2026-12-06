#!/usr/bin/env bash
#
# verify-pack.sh — prove the published artifact works.
#
# Builds nothing and installs nothing: it packs the current tree with `npm pack`,
# unpacks the tarball into a throw-away directory and runs the packaged CLI exactly
# like a consumer would after `npm i -g cache-lint`.
#
# Usage: bash scripts/verify-pack.sh   (or: npm run verify:pack)
#
# Exit 0 on success (prints PASS), non-zero on the first failed assertion.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/cache-lint-pack.XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}

step() {
  printf '==> %s\n' "$*"
}

# ---------------------------------------------------------------------------
# 0. Preconditions
# ---------------------------------------------------------------------------

step "checking build artifacts in $ROOT"
[ -f "$ROOT/dist/cli.js" ] || fail "dist/cli.js missing — run the build first (node scripts/build.mjs)"
[ -f "$ROOT/dist/index.js" ] || fail "dist/index.js missing — run the build first"
[ -f "$ROOT/dist/cost/prices.json" ] || fail "dist/cost/prices.json missing — the price table is imported at runtime"

if ! command -v node >/dev/null 2>&1; then
  fail "node is not on PATH"
fi

# ---------------------------------------------------------------------------
# 1. Pack
# ---------------------------------------------------------------------------

if ! command -v npm >/dev/null 2>&1; then
  step "SKIP: npm is not available, cannot create a tarball"
  printf 'SKIP: cache-lint pack verification (npm not found)\n'
  exit 0
fi

step "npm pack -> $WORK"
if npm pack --json --pack-destination "$WORK" >"$WORK/pack.json" 2>"$WORK/pack.err"; then
  step "packed (npm pack --json)"
else
  echo "npm pack --json failed, falling back to plain 'npm pack':" >&2
  sed -n '1,20p' "$WORK/pack.err" >&2 || true
  npm pack --pack-destination "$WORK" >"$WORK/pack.txt" 2>&1 \
    || { sed -n '1,40p' "$WORK/pack.txt" >&2 || true; fail "npm pack failed"; }
fi

TARBALL="$(find "$WORK" -maxdepth 1 -name '*.tgz' -type f -print -quit)"
[ -n "$TARBALL" ] || fail "npm pack produced no .tgz in $WORK"
[ -s "$TARBALL" ] || fail "packed tarball is empty: $TARBALL"
step "tarball: $(basename "$TARBALL") ($(wc -c <"$TARBALL") bytes)"

# ---------------------------------------------------------------------------
# 2. Unpack into a clean directory and inspect the manifest
# ---------------------------------------------------------------------------

step "extracting tarball"
mkdir -p "$WORK/extract"
tar -xzf "$TARBALL" -C "$WORK/extract" || fail "could not extract $TARBALL"
PKG="$WORK/extract/package"
[ -d "$PKG" ] || fail "tarball has no package/ directory"

for required in \
  package.json \
  dist/cli.js \
  dist/index.js \
  dist/cost/prices.json \
  dist/rules/index.js \
  examples/unstable-agent/agent.json; do
  [ -f "$PKG/$required" ] || fail "tarball is missing $required"
done

# package.json must point its bin/main at files that actually shipped.
node --input-type=module -e '
  import { readFileSync, existsSync } from "node:fs";
  import { resolve } from "node:path";
  const pkgPath = resolve(process.argv[1], "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const targets = [];
  for (const [, rel] of Object.entries(pkg.bin ?? {})) targets.push(rel);
  if (typeof pkg.main === "string") targets.push(pkg.main);
  for (const rel of targets) {
    const abs = resolve(process.argv[1], rel);
    if (!existsSync(abs)) {
      console.error(`FAIL: package.json points at missing file ${rel}`);
      process.exit(1);
    }
  }
  if (!pkg.name || !pkg.version) {
    console.error("FAIL: package.json has no name/version");
    process.exit(1);
  }
  console.log(`  package ${pkg.name}@${pkg.version}: ${targets.length} entry point(s) present`);
' "$PKG" || fail "package.json entry points are broken"

# ---------------------------------------------------------------------------
# 3. Run the packaged CLI from a directory that is not the package root
# ---------------------------------------------------------------------------

step "running the packaged bin"
CLI="$PKG/dist/cli.js"
VERSION_OUT="$(node "$CLI" --version)" || fail "packaged cli --version exited non-zero"
printf '  version: %s\n' "$VERSION_OUT"
case "$VERSION_OUT" in
  cache-lint\ [0-9]*.[0-9]*.[0-9]*) ;;
  *) fail "unexpected --version output: $VERSION_OUT" ;;
esac

HELP_OUT="$(node "$CLI" --help)" || fail "packaged cli --help exited non-zero"
case "$HELP_OUT" in
  *USAGE*) ;;
  *) fail "packaged cli --help does not print USAGE" ;;
esac

RULES_OUT="$(node "$CLI" --list-rules)" || fail "packaged cli --list-rules exited non-zero"
RULE_COUNT="$(printf '%s\n' "$RULES_OUT" | awk 'NF > 0' | wc -l | tr -d ' ')"
[ "$RULE_COUNT" -ge 8 ] || fail "expected >= 8 packaged rules, got $RULE_COUNT"
printf '  rules shipped: %s\n' "$RULE_COUNT"

step "linting the packaged unstable example"
EXAMPLE="$PKG/examples/unstable-agent/agent.json"
set +e
node "$CLI" "$EXAMPLE" --json --min-score 0 --fail-on none >"$WORK/report.json" 2>"$WORK/report.err"
EXAMPLE_STATUS=$?
set -e
if [ "$EXAMPLE_STATUS" -ne 0 ]; then
  sed -n '1,40p' "$WORK/report.err" >&2 || true
  fail "packaged cli could not lint the bundled example (exit $EXAMPLE_STATUS)"
fi

node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const report = JSON.parse(readFileSync(process.argv[1], "utf8"));
  const problems = [];
  if (report.tool?.name !== "cache-lint") problems.push("tool.name");
  if (typeof report.score !== "number") problems.push("score");
  if (!Array.isArray(report.findings)) problems.push("findings");
  if (!report.cost || !(report.cost.wastedPerMonth > 0)) problems.push("cost.wastedPerMonth");
  if (problems.length > 0) {
    console.error(`FAIL: packaged report is missing ${problems.join(", ")}`);
    process.exit(1);
  }
  console.log(
    `  report: score ${report.score} (${report.grade}), ${report.findings.length} findings, ` +
      `${report.cost.wastedPerMonth} CNY/month`,
  );
' "$WORK/report.json" || fail "packaged report failed validation"

# ---------------------------------------------------------------------------
# 4. Also exercise the library entry from the tarball
# ---------------------------------------------------------------------------

step "importing the packaged library"
node --input-type=module -e '
  import assert from "node:assert/strict";
  const { pathToFileURL } = await import("node:url");
  const entry = pathToFileURL(process.argv[1]).href;
  const lib = await import(entry);
  assert.equal(typeof lib.lint, "function");
  assert.equal(typeof lib.renderMarkdown, "function");
  assert.equal(typeof lib.estimateTokens, "function");
  const result = lib.lint({
    target: "<pack-check>",
    subjects: [{ id: "system", kind: "system", text: "stable prompt" }],
    snapshot: { system: "stable prompt" },
  });
  assert.equal(typeof result.score, "number");
  assert.ok(lib.renderMarkdown(result).includes("## cache-lint report"));
  console.log("  library entry exposes lint(), renderMarkdown()");
' "$PKG/dist/index.js" || fail "packaged library entry failed validation"

PKG_VERSION="$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  process.stdout.write(JSON.parse(readFileSync(process.argv[1], "utf8")).version);
' "$PKG/package.json")" || fail "could not read the packaged version"

printf '\nPASS: cache-lint@%s packs, unpacks and runs from a clean directory (%s)\n' \
  "$PKG_VERSION" "$(basename "$TARBALL")"
