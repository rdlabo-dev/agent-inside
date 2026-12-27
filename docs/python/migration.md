# Migration guide (Python)

**Upgrading from a version with model review?** [Remove the reviewer configuration](../reference/python-models.md#migrate-from-model-review) and check how your app confirms changes. A separate `router` can classify questions when you configure three model tiers.

Start with your installed version. If you persist threads, check the storage format changes before switching environments.

## Migrate from 0.7.x

For actions, [check the approved revision alongside `action_id`](../migration.md#check-approval-separately-from-the-operation-id), [raise `VersionConflictError` before a stale write](../migration.md#report-a-stale-revision-before-writing) and [use strings for large IDs](../migration.md#preserve-numeric-action-inputs).

Direct action proposals now use JSON validation, including when you approve a saved proposal. For example, a `date | str` parameter can receive a `date` for an ISO date string. Direct reads and immediate calls with `preview=False` still use Python validation. If this changes what your action does, resolve pending proposals with the old SDK and change the tool contract version before upgrading.

If you only need the final result, keep using `agent.run()`. The SDK no longer accepts `on_progress`. To display progress, [iterate over events from `agent.stream()`](agent.md#track-the-agent-loop) and await `streamed.result` for the outcome of that same turn.

For [HTTP event streams](../reference/http.md#streaming), read `stage` and optional `description` from the JSON object in each `progress` event. Until all servers are upgraded, also accept a bare string as the stage. The new `tool` and `preview` stages report tool selection and proposal preparation. Clients that only show final answers can ignore `text` and `reset`.

Configure tools, model and version when constructing `Agent`. Use `enabled` to change availability per call. For a custom model, implement `generate` for both `run()` and `stream()`. The agent no longer selects a custom `generate_stream` method.

`restore()` now returns the latest completed reply in `output` even when the question and reply exceed the history limit. When saving a structured answer, the SDK records its format in the opaque thread state. Upgrade all readers of that store before saving structured answers. Older SDKs can reject those threads.

## Migrate from 0.6.x

### Continue conversations with a thread ID

Remove any question and answer pairs your app passes to `agent.run()`. The SDK now reads conversation history exclusively from the stored thread.

- To [continue a conversation](agent.md#run-the-agent), pass `storage` from the first turn onward. On each follow-up, pass the returned `thread_id` with the same store.
- For [temporary information](agent.md#give-the-model-information-from-your-app) such as the party size selected on screen, pass `ephemeral` on the turns that need it.

The SDK does not import transcripts from other chat services. Keep those messages in your app and start a new thread for new exchanges.

### Separate old and new snapshots

Use the old SDK and original storage to finish pending proposals and check writes with unknown outcomes. Save new threads in a separate namespace. The new SDK cannot read old snapshots, even those without a summary. See [switching environments and rolling back](../migration.md#incompatible-storage-formats).

### Update custom storage

The [`ThreadStorage` protocol](../reference/python-storage.md#load-and-save) now has two asynchronous methods, `load` and `save`. Built-in adapters already implement both.

| Behavior in 0.6.1 | What changed |
| --- | --- |
| `with_lock` | The SDK no longer calls this method. Handle concurrent updates in `save`. |
| `load(key)` returned an existing thread as a string | `load(thread_id)` returns a `Thread` or `None` if it does not exist. |
| `save(key, data)` replaced a string | `save(thread_id, thread, added)` checks the version and commits the next version atomically. |
| The SDK prefixed keys by default | Custom storage receives the unmodified thread ID. Scope access to the authorized user and resource in the adapter. |

Replace the row context manager from 0.6.0 with these two methods as well.

For version 0, create the thread only if it does not exist. For any other version, require a match. Commit `version + 1` and return `True` on success. Return `False` only for a conflict. Raise an exception for storage failures.

### Check restored results

Restoring a chat returns `history` and the latest saved result even for read-only agents. Check that `status` is `None` when there is no current result. Restoring a standalone tool still returns `None` for a valid thread without a current operation. [HTTP restore](../reference/http.md#requests) returns past messages over both JSON and SSE. Review conversation access, caching, and logging before migrating.

[Long conversations](../reference/context.md#long-conversations) may require extra model calls to compress the history.

## Migrate from 0.5.0

### Handle a stopped turn

Catch [`AgentError`](../reference/errors.md#when-a-turn-stops) from `agent_inside` and inspect `reason` and `limit_reason`. In HTTP and SSE clients, distinguish `max_steps` from `limit`, read the optional `limitReason`, and handle `error` instead of expecting `failed` or an empty 500 response. The [JSON response status](../reference/http.md#http-status-codes) for `limit` and `max_steps` changed from 429 to 422. Remove automatic backoff for these stops. Streaming clients still receive error events.

### Update attachments and tool annotations

Replace file tuples with [attachment dictionaries](agent.md#attach-images-and-pdfs) in calls and custom providers. Narrow the `Result` union by `result.status` before reading proposal fields. Remove direct instantiation and `isinstance(value, Result)` checks. Give every tool registered with an agent or MCP a nonempty docstring. Use a unique string for each input's validation alias.

### Send the decision with the action ID

Replace `approve=key` with `action_id=key, action="approve"` and `reject=key` with `action_id=key, action="reject"`. Rename any business parameter called `action` on a tool that makes changes. A Pydantic alias can preserve the wire name.
Include scoped storage and context when you call `agent.run` or the action function.

### Update the HTTP client and server together

Update both sides of the [HTTP endpoint](../examples/http.md) in one deployment. Send `actionId` and `action` in the body. Legacy decisions return HTTP 400. MCP host callbacks still return a boolean.

## Migrate from 0.4.0

### Replace thread methods with agent calls

Replace `agent.thread()` with [calls to the agent](agent.md#run-the-agent). Remove `storage` from agent construction and pass storage scoped to the authenticated user and resource on each call, including `handle`. You can omit `storage` for a one-off lookup only if no actions are registered. With actions, every call requires storage, including lookups. To continue a conversation even in memory, pass storage and keep the returned `thread_id`.

| v0.4.0 | Current SDK |
| --- | --- |
| `agent.thread().run(question)` | `agent.run(question, context=context, storage=storage)` |
| `agent.thread(id=id).run(question)` | `agent.run(question, thread_id=id, context=context, storage=storage)` |
| `thread.resume(action_id=key, approved=True)` | `agent.run(action_id=key, action="approve", context=context, storage=storage)` |
| `thread.resume(action_id=key, approved=False)` | `agent.run(action_id=key, action="reject", context=context, storage=storage)` |
| `thread.restore()` | `agent.restore(id, context=context, storage=storage)` |

Use `await` for each call. Set per-call limits with `token_budget` and `approval_timeout_ms`.

### Check stored IDs and HTTP requests

Use SDK-generated UUIDs for follow-up questions. If you used custom IDs, check receipts and writes with unknown outcomes in the old environment, then start a new conversation without an ID. Your app maintains the mapping to its own IDs.

Treat action IDs as opaque strings. They are currently 76 characters long. Use text columns for idempotency keys and receipt IDs, and check length limits in downstream systems. Update every worker that can resume a thread before changing approval timeouts. Older runtimes may reject the duration field.

For [HTTP](../examples/http.md), replace the three decision fields with `actionId` and `action`. Read `status` and `output` and handle SSE `error` events. In turn log filters, replace `resume` with `approve` and `reject`.

## Update your app

Check each place where your app uses an older API.

### Handle results and failures

Replace `finish_reason` and `action_status` with [`result.status`](../reference/python-agent.md#async-agentrun). An answer returns `completed`, a completed write returns `executed`, and a rejected proposal returns `rejected`. Read text, typed answers, and public confirmation messages from `output`.

Check token counts in the [turn logs](../reference/logging.md). Handle `outcome_unknown` as a result and check the original service before retrying the write.

### Call actions directly

Agents now require a model. Replace form proposals that select an action by name with a [direct action call](approval.md#test-what-happens-when-the-price-changes). MCP approval callbacks receive the pending result and trusted context directly. Supply a storage factory scoped to the caller.

Function calls, forms, and MCP each store a single action under a stable tool ID. To [restore a new MCP proposal through the action](../examples/python-mcp.md#recover-a-missed-response), pass the server version.

### Separate quotes from approval

Replace `preview_in_chat` with `preview`. For pricing questions, register a lookup that reuses the price calculation and returns only public fields. Check access to the lookup independently. Register it with MCP only if clients need it.

Treat a quote as a regular lookup. Display a saved change only when the service returns a receipt.

Check the authorized tool names on saved threads. To preserve the list, register the lookup as `preview_<name>` with the same permissions. Keep the action's tool ID and contract version if the operation still means the same thing.

### Read pending proposals

Check `result.status == "pending"` both on the initial request and when terms change. The SDK removed the `interrupted` finish reason, `result.interrupt`, and `result.preview`. Read `tool_id`, `summary`, `changes`, `warnings`, and `expires_at` directly from the result, then [show the proposal and ask for a decision](approval.md#approve-or-reject).

Update [JSON and SSE clients](../reference/http.md#pending-approval) and log filters to handle `pending`. HTTP uses top-level camelCase fields.

### Handle errors in your app

Remove `reconcile` from tool definitions and log filters. Catch exceptions from lookups, previews, approval checks, and writes in the code that calls the action or `agent.run()`. Save the thread ID and `action_id` before approval.

For compatible snapshots, use the original tool registration to restore chat receipts. If storage contains only a claim to execute a write, `restore()` returns `outcome_unknown` without querying the service. [Check the original operation](../reference/errors.md#when-the-outcome-is-unknown) before proposing another change. The SDK will not retry the write.

### Migrate direct previews

Actions require approval by default. Pass scoped `storage` to the function or agent. Only trusted host code may set `preview=False`, and only when the app permits immediate execution. An immediate function call returns the validated business result without saving it to a thread.

Discard outstanding hashes. [Call the function](approval.md#test-what-happens-when-the-price-changes) to display a new proposal. Send the displayed `action_id` through the same channel. Ask for a new decision if the terms change.

## Changes since 0.3.0

### Identify actions across deployments

Give every action that uses `preview` a stable `id`, such as `@tool(id="booking.update", preview=quote)`. Lookups can omit it. IDs must be unique within the agent or MCP server. Keep existing tool names.

### Review pending writes before deployment

[Check pending approvals and writes](../migration.md#switch-environments-safely) before deployment. If a saved proposal or a write claimed for execution lacks the original tool ID, the SDK raises an exception and logs `thread_conflict` when a logger is configured. Check the original service by action ID before retrying the write.

### Check input validation

The SDK also validates default values for tool inputs. For example, change `guests: int = "2"` to `guests: int = 2`.
Check Pydantic `Annotated` constraints, validators, and serializers. Direct calls use parameter names. Agents and MCP use input aliases and receive serialized results.

## Migrate from 0.2 to 0.3

Before migrating from 0.2, [resolve pending writes and switch storage safely](../migration.md#switch-environments-safely).

### Update the application

Update [agent-inside](README.md) and add the [MCP extra](../examples/python-mcp.md) if needed. The wheel includes the Rust runtime.

Decorate typed lookups with `@tool()` and keep the docstring and return annotation. Pass the decorated functions to `Agent(model, tools=[...])`.

For MCP, set `enabled` explicitly and recheck permissions in the business service. Before switching issuers, retire the old token endpoint and revoke unused grants and tokens. Obtain fresh authorization for the new resource.

### Migrate model routing

Version 0.3 removed automatic routing. In the current SDK, pass [three models](agent.md#route-questions-by-difficulty) to `model` to route each question.
The SDK classifies questions with `routine.generate` and uses the selected model to propose calls or answer. Remove the old `tier` argument from custom adapters.

### Keep your Chat Completions endpoint

Reuse your URL, API key, and model ID. Update the connection settings before starting a conversation.

Replace `agent-inside[chat]` with `agent-inside` and `openai`. Replace `openai_compatible` with `create_openai` from `agent_inside.providers`. Set `base_url` and `api_key` on `AsyncOpenAI`, then pass `create_openai(client)(model_id)` as the [model](agent.md#choose-a-model-for-the-task).

### Migrate writes that require approval

Register changes alongside lookups in `tools`. Every agent action requires a preview. Set the contract `version` on the agent and pass persistent `storage` on every call. Obtain explicit [user approval](approval.md).

Replace `actions` and `contract_version` with `tools` and `version`. Use a saved thread in place of per-run `operation` and `journal`. Accept `context`, `revision` (formerly `expected_version`), and `action_id` as keyword-only arguments. Use `action_id` to prevent duplicate writes and look up receipts.

[Reopen the thread](approval.md#approve-or-reject) to verify or recover the change. Never apply a 0.2 decision to a 0.3 action.

### Other changes

| Previous behavior | Behavior in 0.3 |
| --- | --- |
| Separate HTTP handlers for chat and resume | [One authenticated endpoint](../examples/http.md) handles questions, decisions, and recovery. |
| Separate authentication or storage of personal tokens | Reuse the host's verified identity or existing OAuth issuer without managing tokens separately. |
| Typed answers and attachments | Pass [files and an output schema](agent.md#attach-images-and-pdfs) per turn and enforce upload limits in the app. |
| Long conversations | [Threads](agent.md#run-the-agent) retain a bounded set of recent exchanges without automatic summarization. |
| Automatic result pagination | Return one page at a time from the business service and declare a cursor on the tool. |
| Tracing | Use `agent.stream()` progress events and reported token counts. No exporter is bundled. |

See the [0.2.0 source](https://github.com/rdlabo-dev/agent-inside/tree/v0.2.0) for legacy integrations.
