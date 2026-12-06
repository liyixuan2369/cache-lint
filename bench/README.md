# Benchmarks

## `corpus-2026-12.json` — real-world system prompt survey

We ran cache-lint's static analysis over a public archive of agent / coding-tool system
prompts (4 repositories, 2,184 files) to answer one question: **how common are
prefix-cache killers in the wild?**

```bash
node scripts/bench-corpus.mjs /path/to/system-prompts-archive/references/archive --no-paths
```

Result (2026-12-06, cache-lint 0.1.0, model `DeepSeek-V4-Flash`, 1,000 calls/day):

| Scope | Files | Any finding | Cache-breaking |
|---|---|---|---|
| Prompt-like system prompts | 464 | 182 (39.2%) | **130 (28.0%)** |
| Whole corpus (.md/.txt) | 1,982 | 243 (12.3%) | — |

"Cache-breaking" means at least one `cache/*` rule fired with `error`/`warn` severity and a
non-zero `impactTokens`. Prompt-like files are classified by an opening heuristic
(`You are …`, `你是…`, `## Role`, `<role>`); documentation files are scanned in file mode,
where only code-level patterns (e.g. `new Date()`) apply.

Caveats, in order of importance:

1. This measures **text that is volatile by construction** (timestamps, per-request IDs,
   signed URLs), not measured cache hit rates. A hit rate needs two real requests.
2. Leaked prompts are snapshots. A literal date inside one is evidence that the runtime
   injects a date, not proof.
3. The classifier is a heuristic; 464 is a lower bound on "real system prompts" in the archive.

No prompt text is stored in the JSON — only counts, rates and file paths are omitted.
