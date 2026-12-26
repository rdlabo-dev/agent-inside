# Compatibility in 1.x

Starting with 1.0, patch releases fix defects and minor releases may add
backward-compatible features. Existing callers using the documented API should
keep working on upgrade. Removing an export, requiring a new argument, changing
an approval default or adding a case to a closed result or event union requires
a major release and migration guidance. Fixes may reject requests that already
violate documented validation or authorization rules.

## Public imports

The [TypeScript reference](reference/typescript.md) and
[Python reference](reference/python.md) list the public signatures and types.

| TypeScript import | Runtime exports |
| --- | --- |
| `@agent-inside/core` | `createAgent`, `tool`, `memoryStorage`, `durableStorage`, `webStorage`, `AgentError`, `VersionConflictError` |
| `@agent-inside/core/cloudflare` | `workersProvider`, `workersJev` |
| `@agent-inside/core/openrouter` | `openRouterJev` |
| `@agent-inside/core/redis` | `redisStorage` |
| `@agent-inside/core/vercel` | `vercelDecisions` |
| `@agent-inside/mcp` | `createMcpServer` |
| `@agent-inside/auth` | `protectMcp` |

| Python import from `agent-inside` | Public names |
| --- | --- |
| `agent_inside` | Names in `agent_inside.__all__`, including `Agent` and `tool` |
| `agent_inside.providers` | `chat`, `decision`, `create_openai`, `create_google` |
| `agent_inside.redis` | `redis_storage` |
| `agent_inside.mcp` | `create_mcp_server`, `register_tools` |

Internal modules, generated file paths and native bindings may change between releases.
Check [dependency compatibility](dependencies.md) before updating a provider or MCP SDK.

## What an upgrade preserves

- **Storage.** A newer 1.x SDK can load threads saved by earlier 1.x releases
  under the same authenticated scope, tool contract and contract version.
  Preserve opaque thread state and implement atomic version checks in
  `ThreadStorage.save`. The thread’s version tracks concurrent writes. The
  app sets the contract version independently of the SDK release. See
  [saved thread migration](migration.md) before changing tools or rolling back.
- **HTTP.** Keep using the documented [requests, status codes and response
  fields](reference/http.md). Accept additional optional response fields.
  Branch on structured statuses and [error reasons](reference/errors.md).
  Human-readable messages may change.
- **Streaming.** Treat `text` as provisional and clear it on `reset`. Await
  the SDK stream’s result for the final answer and turn usage. For HTTP, handle both
  terminal SSE events (`result` and `error`). Neither includes usage.
  Chunk boundaries, timing and model output can vary.
- **MCP.** For a given negotiated protocol version, the SDK preserves tool
  visibility checks, read result mapping and host control of approvals.
  Successful action responses expose `status` and `text`. The host
  still authenticates callers and enforces access when committing changes. See the
  [TypeScript](reference/typescript-mcp.md) and
  [Python](reference/python-mcp.md) server contracts.
