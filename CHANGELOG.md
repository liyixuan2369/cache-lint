# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-12-06

First public release.

### Added

- **Four input modes**: an agent snapshot (`{ system, tools, messages, model, callsPerDay }`),
  a two-request diff (`--diff before.json after.json`) that measures the real common prefix,
  a request log (`.jsonl` / `.ndjson`, one OpenAI / Anthropic / AI Ping request body per line)
  that computes the **cache ceiling** across all requests plus consecutive-pair stability, and
  a directory scan of prompt/code files. Piping a bare system prompt through `--stdin` works too.
- **Twelve rules** across prefix stability, prompt cost and tool-schema hygiene. See
  [`docs/rules.md`](docs/rules.md); `cache-lint --list-rules` prints the live list.
- **Cost estimate in CNY** for every finding: `wastedTokensPerCall × callsPerDay × 30 × input
  price per million`. Prices come from the AI Ping model catalogue (132 models, snapshot dated
  2026-12-06) and only input tokens are counted.
- **Reports**: colour terminal output (zh/en), GitHub-flavoured Markdown for PR comments,
  machine-readable JSON, and an SVG badge. `--badge` writes the file.
- **Policy gates**: `--min-score` and `--fail-on error|warn|info|none`, with exit codes
  `0` clean, `1` policy violation, `2` usage/IO error.
- **Grade cap**: any `error`-level finding caps the letter grade at C (the numeric score is
  unchanged), so a prefix that misses the cache on every call cannot read as "B".
- **Real-world examples** under `examples/real-world/`: a coding agent with an `<env>` block, a
  RAG bot that puts retrieved chunks before the instructions, and a multi-tenant SaaS prompt.
- **Config file**: `cache-lint.config.json` with `model`, `callsPerDay`, `minScore`, `failOn`,
  `locale` and per-rule overrides (`rules: { "cache/no-timestamp": "off" }`).
- **GitHub Action** (`action.yml`) and a Node 20/22/24 CI workflow.
- **Zero runtime dependencies**: Node built-ins only. The browser build is bundled offline and
  computes everything locally.

[0.1.0]: https://github.com/cache-lint/cache-lint/releases/tag/v0.1.0
