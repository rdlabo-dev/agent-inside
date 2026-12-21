# Runtime source map

To follow a question from the app to a tool and back, start with the
[table lookup](../../../../docs/typescript/README.md#ask-about-a-table) and trace one turn below.

[createAgent](agent/create.ts) chooses a [direct transport](agent/direct.ts) or the [AI SDK](providers/ai-sdk/managed.ts) and [binds the conversation store](agent/conversation.ts) once. Both adapters use the [same runtime](agent/runtime.ts). For each message it selects authorized operations, restores the conversation and creates a fresh [Rust-backed decision driver](loop/decisions.ts) with its own usage ledger. The [structured plan](agent/structured.ts) and [AI SDK model session](providers/ai-sdk/model-session.ts) render that turn for their respective model protocols.

[Authorization](agent/authorization.ts) loads trusted context and [selects enabled tools](tools/access.ts) before reading a thread. Both providers use [tool registration](tools/registry.ts) to resolve names once and bind the [shared preview names and descriptions](../../../../runtime/src/chat_previews.rs) to chat actions. [Thread storage](conversation/thread-store.ts) serializes work by authorized thread ID. [Thread state](conversation/thread-state.ts) defines pending approvals, claims and receipts. [Stream delivery](conversation/stream.ts) publishes events from the same run for both transports. [Execution services](agent/interrupt.ts) resolve resumable actions from the shared operation index.

## Follow one turn

1. [Request preparation](agent/request.ts) [validates and snapshots run limits](usage/invocation.ts) before any model call. [Routing](routing/questions.ts) passes model and tool facts to the [Rust driver](../../../../runtime/src/driver.rs). It skips automatic classification when the choice cannot change the model or narrow the reads. Otherwise the [classifier](routing/classifier.ts) informs [model selection](routing/route-model.ts).
2. [Context](context/) restores [older summaries](context/compaction.ts) separately from [recent turns](context/history.ts) and [fits each request](context/live-history.ts). TypeScript measures one turn at a time until [Rust](../../../../runtime/src/compaction.rs) closes the batch. Rust sizes the summary, keeps recent [reviewed user corrections](context/retention.ts) and checks whether a checkpoint advances and shrinks the handoff. The [shared prompt catalog](../../../../runtime/src/prompts.json) supplies instructions for classification, summarization and review.
3. [The host](loop/turn.ts) executes commands from the Rust turn driver. [Generation](loop/generation.ts) and [review](loop/decisions.ts) share one [Wasm instance](wasm.ts) per turn. Each adapter selects the reads visible at this step. Rust [selects the review criteria](../../../../runtime/src/prompts.rs) and [generates the TypeScript questions](../../../../runtime/src/policy.rs). The review loop [summarizes their schemas](tools/read-summaries.ts) only for proposals that need model review. The [output contract](loop/output.ts) validates structured replies.
4. [Usage](usage/) records [observed work](usage/accounting.ts). The [display example](../../../../examples/typescript/usage.mjs) summarizes those records for a user interface. [Conversation storage](conversation/) keeps state across turns. [Error codes and default messages](types/errors.ts) are shared across runs and events. [Transport](transport/) maps errors to HTTP responses.

## Shared contracts and helpers

- [Agent runtime](types/runtime.ts) connects a thread to its execution backend. [Turn contracts](types/turn.ts) describe each step and its trajectory. [AI SDK session tools](types/ai-sdk.ts) describe the operations shared by the catalog, registry and model session.
- [Approval contracts](types/approval.ts) describe configuration, pending requests and user decisions. [Confirmation](tools/confirmation.ts) tracks live handlers and pauses execution.
- [Run results](types/result.ts) own the shared turn accounting and public results. [Conversation events](types/events.ts) define finish reasons and trace entries. [Turn completion](agent/turn.ts) constructs the result. The [run context](agent/run-context.ts) reports that same result after persistence and lock release.
- [Tool declarations](types/tool.ts) define the handler signatures and invocation context. [Provider contracts](types/provider.ts) define model requests and responses. [Inference helpers](providers/inference.ts) extract usage and retain rejected calls.
- [Input snapshots](utils/input.ts), [JSON helpers](utils/json.ts), [observers](utils/observe.ts) and [schema validation](utils/validate.ts) have no dependency on the agent. [Byte accounting](context/outputs.ts) bounds the results sent to each model call.

## Where to make a change

- For a business rule, change the application's tool or policy. For tool definitions and catalog entries, see [registration](tools/registry.ts). [Access checks](tools/access.ts) determine visibility and [standalone bindings](tools/binding.ts) provide typed app calls, and optional preview matching. The [internal adapter](tools/adapter.ts) connects MCP to the same validation and execution path.
- [Chat previews](tools/chat-previews.ts) derive the names and descriptions of opted-in previews. [Preview validation](tools/preview-validation.ts) checks the host snapshot and the public display against the shared Rust rules.
- For tool execution, follow [validated arguments](tools/arguments.ts) and [JSON snapshots](utils/json.ts) through [terminal handlers](tools/terminal.ts) to [call outcomes](tools/outcomes.ts).
- For [event and trace shapes](types/events.ts), see how [observation](conversation/observation.ts) records a [model sample](types/usage.ts). [Error handling](loop/provider-turn.ts) preserves observed usage on failure.
- For tool selection within a turn, see [managed tools](providers/ai-sdk/managed-tools.ts) and [structured tools](agent/structured-tools.ts). The direct provider collects read results once for model input and conversation history.
- For [direct provider construction and model defaults](providers/models.ts) and provider formats, see [AI SDK](providers/ai-sdk/), [Cloudflare](providers/cloudflare/), [OpenRouter](providers/openrouter/), [Vercel AI Gateway](providers/vercel/) and [Responses](providers/responses.ts).
- [Auth](../../auth/src/policy.ts) owns credential scope and membership checks. MCP uses the same [request access types](../../auth/src/access.ts) as Auth. Auth and MCP builds copy the [option checks](utils/options.ts) into their private modules.
- For public imports, check [package exports](../package.json) and the [entry point tests](../test/entrypoints.test.mjs). Keep behavior specs beside the implementation.
