# Upgrade from 0.2 to 0.3

[Resolve pending writes and switch storage safely](../concepts/recovery.md#switch-traffic-safely) before moving from 0.2.

## Update your app

Upgrade [agent-inside](README.md) with the [MCP extra](mcp.md) if needed. The wheel includes the Rust runtime.

Decorate typed lookups with `@tool()`. Keep the docstring and return annotation. Pass the decorated functions to `Agent(model, tools=[...])`. Use `agent.thread()` for follow-ups.

Set `enabled` explicitly for MCP. Recheck permissions in the business service. Retire old token endpoints and revoke obsolete grants and tokens before switching issuers. Require fresh authorization for the new resource.

### Keep a Chat Completions endpoint

Keep your endpoint URL, API key and model ID. Replace the old connection before running your first conversation.

Replace the `agent-inside[chat]` extra with `agent-inside` and `openai`. Replace `openai_compatible` with `create_openai` from `agent_inside.providers`. Configure an `AsyncOpenAI` client with `base_url` and `api_key`, then pass `create_openai(client)(model_id)` as the [model](models.md).

### Move an approved write

For new operations, register changes alongside reads in `tools`. Supply a preview, a receipt lookup (`reconcile`), durable `storage` and a contract `version`. Every change needs explicit approval.

Replace `actions` and `contract_version` with `tools` and `version`. Replace the per-run `operation` and `journal` with a stored thread. Accept `context`, `revision` (formerly `expected_version`) and `action_id` as keyword-only arguments. Use `action_id` to deduplicate the write and find its receipt.

[Reopen the thread](drafts.md#from-a-question-to-a-confirmed-change) to confirm or recover a change. Never replay a 0.2 decision against a 0.3 action.

### Other changes

| Previous experience | 0.3 experience |
| --- | --- |
| A function exposed in the app, chat and MCP | One typed read. Explicitly enable MCP exposure. |
| Model selection and separate review services | One model by default. Override review with `reviewer`. For dedicated text review, use `provider.decision_model(id)`. See [models](models.md#choose-a-separate-reviewer). |
| Direct action execution or a host approval journal | Use [a model-free agent](drafts.md) for preview, explicit approval and receipt recovery. |
| Chat and resume HTTP handlers | One authenticated endpoint for a question, decision or restore. |
| Separate authentication or personal token stores | Reuse verified host identity or an existing OAuth issuer. No token administration. |
| Typed replies and attachments | Pass [files and an output schema](models.md#send-an-image) per turn. Set upload limits in your app. |
| Long-running conversations | Bounded recent dialogue. No automatic summary. |
| Automatic result slicing | Return a page from the business service and declare its cursor in the tool. |
| Tracing | Use `on_progress` and reported token usage. No bundled exporter. |

For earlier integrations, see the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0).
