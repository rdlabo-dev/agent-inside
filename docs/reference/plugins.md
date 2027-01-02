# Agent plugins (E experiment)

Use a plugin to narrow the tools for **one model request**, supply a short
hint, or annotate an authorized lookup. To try it offline, follow the
[TypeScript](../typescript/agent.md#adjust-the-next-model-request) or
[Python](../python/agent.md#adjust-the-next-model-request) booking example.

Register trusted objects in `plugins` when creating an agent. Each object
has an `id` and `hooks`. Start the ID with a lowercase ASCII letter. Use
lowercase ASCII letters, digits and single hyphens between words. Invalid
or duplicate IDs fail at agent creation. Keep versions in the package.

## Choose the decision your app owns

Keep access checks and caching in the service. Bind defaults to one request
or screen. For example, 25 bottles in cases of 12 mean two full cases and
one loose bottle in inventory, but three shipping boxes. Honor explicit user
intent. Never mutate a shared default while concurrent users are waiting.

| Decision | TypeScript | Python |
| --- | --- | --- |
| Select tools, annotate or project current reads, or answer from a fresh batch | `beforeGenerate` | `before_generate` |
| Give a correction hint or repair an invalid read | `onValidationError` | `on_validation_error` |
| Request another model attempt before a batch runs or a draft is delivered | `afterGenerate` | `after_generate` |

The same path applies to `run`, `stream` and host-side `handle`. Classification,
compression, direct tool calls and MCP requests skip all three. No hook grants
access, runs a tool or approves a change.

The first hook runs once before checking the [64 KiB request limit](context.md#limits).
Selection and shorter views can help a request fit. Rebuilding it adds no hook call.
Existing limits on individual tool results still apply before projection.

## Hook signatures

Register only the callbacks you need in TypeScript `AgentPlugin.hooks` or
Python `AgentPlugin(id=..., hooks=AgentHooks(...))`. Each callback receives
one input object. Return nothing (`None` in Python) to accept the default.

| TypeScript callback and result | Python callback and result |
| --- | --- |
| `beforeGenerate(input: BeforeGenerateInput)` → `BeforeGenerateOutput` | `before_generate(ctx: BeforeGenerateInput)` → `BeforeGenerateOutput` |
| `onValidationError({ question, step, tool, args, issue })` → `{ feedback }` or `{ args }` | `on_validation_error(ctx: ValidationErrorInput)` → `ValidationErrorOutput` |
| `afterGenerate({ question, step, tools, getReads, calls, text })` → `{ retry: { feedback } }` | `after_generate(ctx: AfterGenerateInput)` → `AfterGenerateOutput` |

## What the hook receives

Every before-generation callback sees the same original input. Treat it as read-only. See
`BeforeGenerateInput` in [TypeScript](@agent-inside.core.md#beforegenerateinput)
and [Python](python.md#beforegenerateinput).

| TypeScript | Python | Value |
| --- | --- | --- |
| `question` | `question` | The user's question for this turn. |
| `step` | `step` | Zero-based count of ordinary model requests within this turn. A correction or final answer advances it. |
| `tools` | `tools` | Available definitions, each with `name`, `description`, `inputSchema` and optional `outputSchema` (Python `input_schema`, `output_schema`). |
| `getReads()` | `get_reads()` | New authorized lookups in execution order. Each has a `tool` definition, public `args` and public `result`. |
| `answerOnly` | `answer_only` | The model must answer without tools. The list is empty. You can still annotate a lookup. |

For example, a single model request at step 0 can trigger two lookups.
The next model request is step 1 even though each lookup used a step of
the execution budget (`limits.maxSteps` or `limits["max_steps"]`).
Each new question starts again at 0.

The `tools` list describes **this request**. Each read's `tool` carries the
definition offered **when the model requested that lookup**. Interpret
`args` using that definition. For example, if a temperature input changes
from Celsius to Fahrenheit between requests, the earlier reading of 22
still has its Celsius input schema.

The read function expires when the hook returns. It runs no tools.
The first request has no reads, even in a saved conversation. A later
request can include earlier reads **from this turn** alongside newer
ones. Use their indices from this invocation. If the batch was truncated,
argument validation changed the input or the SDK cannot verify the output
schemas, the hook gets no reads. Reordering object keys in an output
schema preserves access. Changing a field's unit in its description
invalidates the batch. Loss of required access stops the turn.
Keep application checks in place even when the agent has plugins.

## What the hook returns

Return `undefined` in TypeScript or `None` in Python to leave the request
alone. Otherwise return an object or dictionary containing any of these
fields. The SDK runs plugins in registration order. See
`BeforeGenerateOutput` in [TypeScript](@agent-inside.core.md#beforegenerateoutput)
and [Python](python.md#beforegenerateoutput).

| TypeScript | Python | Effect for this request |
| --- | --- | --- |
| `activeTools` | `active_tools` | Offer only names present in every supplied list. The original order is preserved. An empty list offers no tools. |
| `context` | `context` | Add text before the question. This text **goes to the model**. The app's private `context` passed to tools stays separate. |
| `notes` | `notes` | Append text to individual lookup results. Each entry has a zero-based `readIndex` (Python `read_index`) and `text`. |
| `replacements` | `replacements` | Pair a read index with a JSON `result`. A second proposal for that index restores the original view. |
| `answer` | `answer` | Supply one text answer after a fresh complete batch. Distinct answers fall back to inference. |

For example, one plugin keeps `tables` and `hours`. Another keeps `tables`
and `menu`. Only `tables` is offered. The SDK rejects a model call for
a tool outside that set. The next generation starts from the currently
authorized tools again. Use the app's access checks and `enabled` to enforce
permissions. A filter can accidentally hide a necessary tool.

The SDK joins context strings and notes on the same read with line breaks
in registration order. A result with notes reaches the model as the selected
JSON followed by those lines. The SDK does not resolve conflicts between
notes. Check combined plugins in both orders. Hints can add input tokens.
They leave saved evidence unchanged, though the model may repeat them in
an answer or proposed call.

## Model views and final answers

Other callbacks and storage retain the original evidence. Prefer a subset
with the same field names and units. Explain positional rows in a note if
the output schema describes objects. In Python use `list[PluginReplacement]`
when collecting rows incrementally.

Each `afterGenerate` reviewer also sees a direct `answer` as `text` with
empty `calls`, before model-only filters and projections apply. Supply
JSON text for structured answers. Normal output validation still applies.

If no reviewer rejects the direct answer, the SDK skips the model call.
If a reviewer returns `retry`, the SDK drops the direct answer and uses
the prepared model request, including any tool restrictions. It sends
neither the rejected text nor that review's feedback as a correction.
The model response goes through review at the **same step**. Review each
proposal even when the step number repeats. For example, a reviewer can
reject a direct answer of 40 boxes and then check the model's answer of
4 against the same stock lookup.

## Repair and review

The validation callback gets the question, step, one tool definition,
the invalid public argument object and the first issue. Read `issue.path`
(Python `ctx.issue.path`) for field names and integer array indices. An empty
path means no specific location is available. The SDK uses the generic
`issue.message` value `Invalid tool input` to avoid exposing validator details.

Return a short `feedback` string or complete corrected `args` for a read.
One agreed correction gets one validation attempt. Successful repair takes
precedence over hints. Conflicting corrections leave the normal error path
in place. If the optional hint would exceed the turn's text limit, the
SDK retries with the ordinary validation instruction alone.

For a model response, the reviewer receives the question, step, offered tools and
the same read accessor as before generation. For a draft, `calls` is empty
and `text` is the proposed answer. For a batch, `text` is absent (Python
`None`) and `calls` holds all validated calls. Use `call.name` and `call.args`
(Python `call["name"]` and `call["args"]`) to review corrected public
arguments **before application-specific schema transforms**. Check business
limits in the service. A batch above the 16 KiB review bound stops before
dispatch. A reviewer also sees model drafts before structured output
validation. Return `{ retry: { feedback: 'Check the selected product.' } }`
(Python `{"retry": {"feedback": "Check the selected product."}}`) to reject
a batch or draft. Feedback is joined in order for one budgeted retry.
If no retry fits, the rejected proposal stays rejected.
An answer-only retry stays tool-free. With review enabled, streamed text
waits for acceptance, which increases time to first text.

## Failures and trust

- Synchronous callbacks are the default. Use `AgentPlugin<'async'>` with
  `timeoutMs` or Python `AsyncAgentPlugin` with `AsyncAgentHooks` and
  `timeout_ms` to await callbacks. Choose 1–60,000 ms per hook. Once the
  deadline passes, read access expires and late results are ignored even
  if the event loop has not yet run the timeout handler. Timing out cannot
  undo side effects or interrupt CPU-bound work. A reviewer is advisory.
  If it throws or times out, the SDK continues and counts the failure
  in the [turn log](logging.md) when logging is enabled. An answer can reach the user without a successful
  review. Another reviewer's explicit rejection still applies.
- A hook that throws, times out, names an unavailable
  tool, refers to a missing read, or returns malformed data loses its entire
  proposal. Other plugins can still contribute.
- Keep each context string and note nonblank and at most 16 KiB in UTF-8.
  A serialized proposal must fit in 64 KiB. The [ordinary request](context.md#limits)
  takes priority. The SDK can drop extra text to preserve tools and history.
  Valid tool filters still apply when the hints do not fit. Keep hooks
  fast and free of side effects.
- **Install only code you trust with every public field.** The original
  [calculator prototype](https://github.com/rdlabo-dev/agent-inside/tree/23d3747f20e9a58b8911b5bbe953ddf1edf23821)
  withheld values until calculators agreed on a column. Here a plugin
  can inspect the complete public results of all eligible lookups.
  Lazy access saves copying. It provides no field-level isolation.
- The SDK supplies no tool execution functions, private application context
  or credentials through the hook. Keep secrets out of public descriptions,
  inputs and results. Plugins run in the app process without a sandbox.
  Expiring the read function cannot recall data that a plugin already copied.
