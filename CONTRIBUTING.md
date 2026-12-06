# Contributing to cache-lint

Thanks for taking the time to contribute. This project is small on purpose, so the rules are
short and mostly mechanical.

## Ground rules

1. **Zero runtime dependencies.** Anything under `src/` may import `node:*` built-ins only.
   `dependencies` in `package.json` must stay empty. `devDependencies` are limited to
   `typescript`, `@types/node` and `esbuild` (the browser bundler).
2. **No network at runtime.** The CLI never uploads prompts, calls an API or fetches the price
   table. Prices are a checked-in JSON snapshot.
3. **Node >= 20.** ESM only, `"module": "NodeNext"`, imports carry the `.js` suffix.
4. **TypeScript strict.** `strict` and `noUncheckedIndexedAccess` are on; do not add `any`
   escape hatches or `@ts-ignore` to work around them.
5. **Tests are `node --test`.** No vitest, no jest, no mocha. Test files are `.mjs` and import
   from `dist/`, never from `src/`.

## Local workflow

```bash
npm install                # dev dependencies only
npm run build              # node scripts/build.mjs (tsc + prices.json copy + chmod bin)
npm test                   # build + node --test (discovers test/**/*.test.mjs)
npm run demo               # lint examples/unstable-agent/agent.json
npm run verify:pack        # npm pack into a temp dir and run the installed binary
```

`dist/` is generated and git-ignored. Do not commit it.

## Adding a rule

1. Create `src/rules/<category>-<slug>.ts` exporting a `Rule` object with an id of the form
   `<category>/<slug>` (lowercase kebab-case), a title, a description, a `defaultSeverity` and
   a `detect(ctx)` function.
2. Register it in `src/rules/index.ts` (both the `builtinRules` array and the named export).
3. Add at least two test cases under `test/unit/rules/` — one that fires, one that stays quiet
   on the near-miss that motivated the rule. Both must run offline in under a second.
4. Document it in `docs/rules.md` and add a row to the rule table in both READMEs.
5. Set `impactTokens` honestly: it is the number of tokens that become uncacheable *because of
   this finding*, i.e. the token count from the first volatile byte to the end of the subject.
   Leave it `0`/absent for findings that do not affect caching.

The full walk-through, with a code template, is in [`docs/architecture.md`](docs/architecture.md).

## Commit messages

Conventional Commits, imperative mood, one topic per commit:

```
feat(rules): add cache/signed-url
fix(core): do not charge info findings with zero impact
docs(readme): correct the --calls default
test(e2e): assert the markdown table header
chore(ci): bump the Node matrix to 20/22/24
```

Allowed types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
Breaking changes use `feat!:` / `fix!:` and a `BREAKING CHANGE:` footer.

## Pull requests

- Keep the diff focused; do not mix a rule change with formatting churn.
- Run `npm test` and `npm run verify:pack` before opening the PR.
- Paste the `--markdown` output of `examples/unstable-agent/agent.json` if your change touches
  scoring, cost or report rendering.
- Do not bump the version or edit `CHANGELOG.md` — the maintainer does that at release time.

## Reporting bugs

Open an issue with the output of:

```bash
node dist/cli.js --version
node dist/cli.js <your-input> --json
```

Redact prompt text you cannot publish; the JSON output is enough for most triage.
