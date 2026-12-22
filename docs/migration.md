# Upgrade from 0.2 to 0.3

## Switch traffic safely

1. Pause new writes on the old deployment. Finish or expire its pending approvals there. Reconcile uncertain writes against the original service before retrying.
2. Keep old snapshots separate. Start 0.3 threads in a fresh storage namespace scoped to the authenticated user and resource. Never replay an old approval against a new tool.
3. Verify access, approval, rejection and recovery on a test booking before switching traffic. To roll back, pause writes and reconcile the new deployment first. Reopen only the old namespace with the old code. Check business records again before accepting a change.

## Update your app

Upgrade the [core SDK](README.md) and any [MCP or auth packages](mcp.md) together. The published SDKs include the Rust runtime.

- **TypeScript** — Remove `kind: ToolKind.Read` from reads. Supply `outputSchema` for the public result. Replace `agent.startThread()` with `agent.thread()`. Let TypeScript infer the tool map so it can check action arguments and required storage. For NestJS, mount the [HTTP handler](../BUILD.md#app-http-endpoint) in your existing authenticated route.
- **Python** — Decorate typed lookups with `@tool()`. Keep the docstring and return annotation. Pass the decorated functions to `Agent(model, tools=[...])`. Use `agent.thread()` for follow-ups.
- **Both** — Set `enabled` explicitly for MCP. Recheck permissions in the business service. Retire old token endpoints and revoke obsolete grants and tokens before switching issuers. Require fresh authorization for the new resource.

### Keep a Chat Completions endpoint

Keep your endpoint URL, API key and model ID. Replace the old connection before running your first conversation.

- **TypeScript** — Replace `openAICompatible` from `@agent-inside/core/provider`. Install `@ai-sdk/openai@4`, import `createOpenAI` from `@ai-sdk/openai` and pass `createOpenAI({ baseURL, apiKey }).chat(id)` as the [model](models.md#typescript).
- **Python** — Replace the `agent-inside[chat]` extra with `agent-inside` and `openai`. Replace `openai_compatible` with `create_openai` from `agent_inside.providers`. Configure an `AsyncOpenAI` client with `base_url` and `api_key`, then pass `create_openai(client)(model_id)` as the [model](models.md#python).

### Move an approved write

For new operations, register changes alongside reads in `tools`. Supply a preview, a receipt lookup (`reconcile`), durable `storage` and a contract `version`. Every change needs explicit approval.

- **TypeScript** — Remove `kind: ToolKind.Action` and `approval`. Use `result.actionId` when `result.interrupt` is present. Pass that ID to `resume` as `actionId` in place of `interruptId`. In execution and receipt lookup, `actionId` replaces `idempotencyKey`. Use `revision` in place of `expectedVersion` when committing.
- **Python** — Replace `actions` and `contract_version` with `tools` and `version`. Replace the per-run `operation` and `journal` with a stored thread. Accept `context`, `revision` (formerly `expected_version`) and `action_id` as keyword-only arguments. Use `action_id` to deduplicate the write and find its receipt.

[Reopen the thread](drafts.md#from-a-question-to-a-confirmed-change) to confirm or recover a change. Never replay a 0.2 decision against a 0.3 action.

### Other changes

| Previous experience | 0.3 experience |
| --- | --- |
| A function exposed in the app, chat and MCP | One typed read. Explicitly enable MCP exposure. |
| Model selection and separate review services | One model by default. Override review with `reviewer`. For dedicated text review, use `provider.decisionModel(id)` in TypeScript or `provider.decision_model(id)` in Python. See [models](models.md#choose-a-separate-reviewer). |
| Direct action execution or a host approval journal | Use [a model-free agent](drafts.md) for preview, explicit approval and receipt recovery. |
| Chat and resume HTTP handlers | One authenticated endpoint for a question, decision or restore. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Pass [files and an output schema](models.md#send-an-image) per turn. Set upload limits in your app. |
| Long-running conversations | Bounded recent dialogue. No automatic summary. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Dedicated tracing package | Progress callback and reported token usage. No bundled exporter. |
| Framework and deployment examples | [Serverless NestJS](../examples/typescript/serverless-nestjs/) and runnable service, HTTP, SQL and MCP cases in [test](../test) and the [Playground](../playground). |

For earlier integrations, see the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0).
