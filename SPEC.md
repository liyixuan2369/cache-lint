# cache-lint — build spec (internal)

> Read this before touching code. It is the contract between parallel workstreams.

## What we are building

A dependency-free Node >= 20 CLI + library that answers one question:

> "How much of my LLM prompt prefix is being re-billed on every call because it changes,
>  and how much money does that cost me per month?"

It works on:
1. an **agent snapshot** JSON (`{system, tools, messages, model, callsPerDay}`) — precise mode;
2. **two snapshots** (`--diff before.json after.json`) — measures the real common prefix;
3. a **directory** of prompts/code — heuristic scan mode;
4. **stdin** — a bare system prompt.

## Hard constraints

- **Zero runtime dependencies.** Node built-ins only (`node:fs`, `node:path`, `node:util`, ...).
- TypeScript, ESM, `"module": "NodeNext"`, `strict: true`, `noUncheckedIndexedAccess: true`.
- Build = `tsc -p tsconfig.build.json && node scripts/copy-assets.mjs` → `dist/`.
- Tests = **`node --test`** with `.mjs` files under `test/`, importing the **built** artifacts
  from `dist/` (never from `src/`). No vitest, no jest.
- All human-facing report text must support `zh` and `en` (default `zh`).

## File map / ownership

| Path | Owner | Notes |
|---|---|---|
| `src/core/*` | lead | types, analyzer, loader, prefix math, score, tokenizer |
| `src/cost/*` | lead | AI Ping price table (132 models) + cost estimate |
| `src/report/*` | lead | terminal / markdown / json / svg badge |
| `src/cli.ts`, `src/index.ts`, `src/browser.ts` | lead | entry points |
| `src/rules/*` | rules-dev | rule implementations + `rules/index.ts` registration |
| `test/unit/rules/*` | rules-dev | one test file per rule |
| `test/**` (rest), `scripts/verify-pack.sh` | qa-dev | core/cli/e2e/web tests |
| `web/**`, `scripts/build-web.mjs` | web-dev | browser demo + bundler |
| `README*.md`, `docs/**`, `action.yml`, `.github/**`, `LICENSE`, `CHANGELOG.md` | docs-dev | |

Do not edit files owned by others. If you need a change in someone else's file, write it in
your report instead of editing.

## Public interfaces (do not change)

```ts
// src/core/types.ts — the essentials
export type Severity = 'error' | 'warn' | 'info';
export interface Finding {
  ruleId: string; title: string; severity: Severity; message: string;
  detail?: string; subjectId?: string; file?: string; line?: number; column?: number;
  snippet?: string; suggestion?: string; impactTokens?: number; docs?: string;
}
export interface Rule {
  id: string;                 // '<category>/<slug>', e.g. 'cache/no-timestamp'
  title: string;
  description: string;
  category: 'cache' | 'cost' | 'tooling' | 'safety';
  defaultSeverity: Severity;
  docs?: string;
  detect(ctx: RuleContext): void;
}
export interface RuleContext {
  input: LintInput;           // { target, subjects, snapshot?, diff? }
  subjects: Subject[];        // { id, kind: 'system'|'tools'|'messages'|'file', text, file?, lineOffset? }
  snapshot?: AgentSnapshot;
  prefix?: PrefixAnalysis;    // only when --diff was used
  options: ResolvedOptions;   // { model, callsPerDay, minImpact, locale, rules }
  report(f: { message: string; severity?: Severity; subjectId?: string; file?: string;
              line?: number; column?: number; snippet?: string; suggestion?: string;
              detail?: string; impactTokens?: number }): void;
  helpers: {
    estimateTokens(text: string): number;
    lineColAt(text: string, index: number): { line: number; column: number };
    allText(): string;
    subjectText(kind: 'system'|'tools'|'messages'|'file'): string;
  };
}
```

`impactTokens` semantics: **how many tokens become uncacheable because of this finding**,
i.e. `estimateTokens(subject.text.slice(offsetOfTheVolatileThing))`. The engine takes the
**maximum** `impactTokens` across findings as "tokens re-billed per call" (the earliest
mutation is the one that breaks caching). Report `0`/omit for findings that do not affect caching.

## CLI contract

```
cache-lint <path> [--json|--markdown] [--badge out.svg] [--min-score N] [--fail-on error|warn|info|none]
                 [--model ID] [--calls N] [--config file] [--locale zh|en] [--no-color]
cache-lint --diff a.json b.json
cache-lint --stdin | cache-lint -
cache-lint --list-rules | --help | --version
```

Exit codes: `0` clean, `1` policy violation (`--min-score` / `--fail-on`), `2` usage/IO error.

## Test conventions

- `test/unit/**/*.test.mjs` — pure functions and rules, `import { ... } from '../../../dist/index.js'`.
- `test/e2e/cli.test.mjs` — `spawnSync(process.execPath, ['dist/cli.js', ...])`, assert stdout/exit code.
- `test/e2e/pack.test.mjs` (optional) — `npm pack`, install into a temp dir, run the bin.
- Every test must be deterministic, offline, and finish in < 5s.
- `node --test test/` discovers `*.test.mjs` recursively.

## Definition of done

1. `npm run build` clean (tsc strict, no errors).
2. `npm test` green.
3. `node dist/cli.js examples/unstable-agent/agent.json` prints a report with ≥ 4 findings and a
   non-zero monthly waste; `examples/stable-agent/agent.json` scores ≥ 90.
4. `node dist/cli.js --diff examples/diff/before.json examples/diff/after.json` reports prefix stability.
5. `npm pack` produces a tarball whose installed bin runs (`scripts/verify-pack.sh`).
6. Web demo lints pasted text in the browser with no network access.
