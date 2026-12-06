# Security policy

## Scope

cache-lint is a local static linter. The CLI and the library:

- read the files or stdin you point them at;
- compute token estimates, findings, scores and a cost estimate;
- write only the files you explicitly ask for (`--badge`, shell redirection).

It has **zero runtime dependencies**, opens **no network connections**, and sends **no
telemetry**. Your prompts, tool schemas and messages never leave the machine. The optional web
page under `web/` is also local-only: it bundles the linter and runs entirely in the browser.

The price table (`src/cost/prices.json`) is a checked-in snapshot of the AI Ping model
catalogue; it is not fetched at runtime.

## Things worth knowing

- Inputs are untrusted text that gets regex-scanned; no input is ever executed.
- Reports contain verbatim snippets from your prompt (up to 160 characters per finding). Treat
  `--json` / `--markdown` output as you would treat the source prompt itself before pasting it
  into a public PR or issue.
- The GitHub Action runs the same binary in your runner. It does not exfiltrate the report; the
  only output beyond logs is the Markdown you ask it to write to `$GITHUB_STEP_SUMMARY`.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Email the maintainer with:

- affected version (`cache-lint --version`),
- a minimal reproduction (input + command + observed output),
- the impact you believe it has.

You will get an acknowledgement within a few days. Once a fix is released, we are happy to
credit you in the changelog.
