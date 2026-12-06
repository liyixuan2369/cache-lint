# Examples

## Minimal pairs

| File | What it shows |
|---|---|
| `unstable-agent/agent.json` | A customer-support agent that injects the clock, session id and request id at the top of the system prompt. Expected: **46/D, 7 findings, ¥60/month** at 4,000 calls/day. |
| `stable-agent/agent.json` | The same agent with volatile values moved out of the prefix. Expected: **100/A, 0 findings**. |
| `diff/before.json` + `diff/after.json` | Two consecutive real requests that differ by one second and one trace id. `--diff` measures the real common prefix: **6% stable**. |

## Provider payloads (drop-in from the wire)

| File | Shape |
|---|---|
| `openai-request.json` | OpenAI / AI Ping / DeepSeek chat payload: `messages[]` + `tools[{type:'function',function:{…}}]` |
| `anthropic-request.json` | Anthropic Messages payload: `system: [{type:'text'}]` + `tools[{name, input_schema}]` |

`cache-lint` normalises both into its internal snapshot, so you can point it straight at a
captured request instead of hand-writing a config.

## Real-world shapes

| File | What it models | Typical finding |
|---|---|---|
| `real-world/coding-agent.json` | A Claude-Code-style agent with an `<env>` block (cwd, git branch, date, session id) | Those four lines break the cache for the rest of a 1.5k-token prefix |
| `real-world/rag-bot.json` | A RAG support bot that puts retrieved chunks *before* the instructions | Every retrieval call rewrites the prefix; large prefix + guaranteed miss |
| `real-world/multi-tenant-saas.json` | A B2B assistant with tenant/user/role in the system prompt | Per-tenant prompt means a per-tenant cold cache |

Run them all:

```bash
for f in examples/real-world/*.json; do node dist/cli.js "$f" --no-color | head -8; done
```
