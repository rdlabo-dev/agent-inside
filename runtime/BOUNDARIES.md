# Shared turn

When a new binding would have to repeat a decision, first check whether
the shared runtime can make it from facts the host already has.

- At registration, pass names, descriptions and the action flag to
  `Turn.catalog`. Only render authorized entries. Estimates are ordinary
  reads with their own output schema and access policy.
- `Turn.step` consumes JSON facts and selects the next operation. The runtime
  orders dialogue from the stored thread before read evidence and dispatches
  validated tool calls. Render the current question between dialogue and reads. Send
  `hasFiles` and `structured` alongside `open` and `guidance` when the question
  includes attachments or requests a structured reply. Keep the file bytes and
  output schema in the binding. Check supplied filenames with
  `Turn.valid_filename` before inference. The host sets upload limits.
  Never persist screen data as dialogue.
- Call `Turn.use_read_history` before running the current schemas on stored
  lookups. Pass each validated lookup to `Turn.step` as a JSON string so the
  enclosing thread does not reduce its nesting limit. Storage keeps ordinary
  objects. Rust rechecks the final request when opening the turn. Attachments
  and ephemeral screen data exclude both prior lookups and new lookup storage.
  For other questions Rust selects complete groups from recent assistant
  messages, checks tool bindings and attaches them to their original dialogue
  as `previousReads`.
  Keep these separate from current evidence, compression and approval.
- With three models, classify each new question once before proposing a
  tool or answering. A simple lookup should stay on the routine model,
  while a complex planning question can use advanced on the same thread.
  Only the question text reaches classification. Its result can select a
  tier but never dispatch a tool. Rust owns selection and escalation.
  Use the configured router for classification only, defaulting to routine.
  Count the extra request against usage. Single-model runs and human
  decisions must incur no routing request.
- A `compress` command supplies its own input for one tool-free generation.
  Rust may request it before generation on the next unbudgeted chat turn.
  Exclude covered
  messages when committing the notes, so later turns cannot replay them.
  Omit current files, output schema and app guidance. Return a text response,
  null on provider failure or a skip receipt when the measured request cannot
  be sent. Rust owns batching, notes validation and retention. Keep
  notes out of restored messages and action evidence.
- Rust assigns message IDs, validates the active originals against saved state
  and records the last covered assistant ID with the notes. It counts new
  messages since the last committed save. Bindings pass that suffix to
  storage alongside the thread and advance the version only on success.
  Key/value snapshots and SQL archives use the same contract.
  Storage sees a notes object. Only the private `saved` and `save` payloads
  carry it as `compressionJson` so Rust can parse it independently. If notes
  cannot be encoded or decoded, omit them. Invalid execution state still
  blocks recovery. Pass a stored action separately as `saved.actionJson` to
  avoid adding the depth of the opening request to the proposal. Leave
  the stored action in its original object form.
- For a decision, use `Turn.action_thread(actionId, action)` to validate the decision and locate the saved row in
  storage scoped by the host to the authenticated owner and resource.
  Rust checks the full offer ID against the loaded snapshot. Restore by thread ID without dispatching a write.
- For chat HTTP, cap incoming chunks at `Turn.body_limit()` in total. Pass
  the body bytes to `Turn.chat_request` before starting SSE or accessing a
  thread. Include model, storage and action availability. Rust validates the
  operation before returning a request or a thread conflict. Malformed input
  remains HTTP 400. Use `Turn.chat_status` for JSON results. SSE sends the
  same result on the open stream. Rust permits live drafts with `stream: true`
  only for plain answers without attachments or authorized actions.
  Classification and compression stay private. Bindings own transport,
  provider streaming, preamble resets and cancellation. If the turn requests
  another generation, clear any emitted draft before reporting progress.
  Only the turn decides whether the answer was blank.
  Use `Turn.text_limit()` to bound live drafts. Require a provider finish
  signal before accepting an answer or dispatching a tool. On a truncated
  stream discard the draft and fail the turn without saving it.
- Before decoding raw model arguments or structured answers in a binding,
  use `Turn.valid_model_json` to reject duplicate fields and decimals that
  change value or round differently across decoders. For serialized app
  results and stored replies, `Turn.valid_app_json` checks duplicate fields
  and JSON round trips without converting measurements to decimal inputs.
  The binding still validates the resulting value
  against the app schema. Check access before each model request, including
  a fallback after a stream fails to open.
- Validate tool input and check access before dispatch. Rust bounds the
  proposal together with current read evidence and suppresses duplicate calls.
  For a visible tool whose arguments fail validation, send `invalidCall`
  with the offered input schema, original arguments and first issue path
  and category. Only `invalidOutput` requests a tool-free repair of answer
  text. For schema failures include the answer schema, raw JSON and up to
  three issue paths and categories. For tool calls, follow explicit properties,
  items and local references. Only tool-free answer repair can also follow a
  single non-null branch. Report a type mismatch only when the original
  JSON value conflicts with a declared type. Never send rejected values or
  validator messages back to the model. A null structured response still stops the turn.
- Measure serialized requests in the host. Combine model request
  counts with `Turn.usage`. Missing or invalid counts remain unknown.
  `Turn.limit_reason` checks question and request sizes first, then returns
  `token_budget` if a configured budget is spent or usage is unknown. Human
  decisions and restores do not consume inference budget. On a local
  `request_size` failure, ask `Turn.request_omission` which optional data to
  drop, then measure again before sending. Never drop validation schemas.
  With a successful read, return its offered output schema if present.
  Rust keeps one definition per read name for tool-free answers in this
  turn. Repeated calls must supply byte-identical definitions for that
  tool's hint. Use `hintedGenerate` when present. Drop it before saved results if
  the request exceeds the size limit. Keep it out of history and evidence.
- For [agent plugins](../docs/reference/plugins.md), check IDs at registration
  with `Turn.valid_plugins`. Invoke registered callbacks in registration
  order on the same public input once per ordinary generation. Recheck access
  at each callback, when reading results and before inference. Build the
  isolated read snapshot only on demand. `Turn.reads_match` verifies the
  current definitions and batch integrity. Compare the JSON values of output
  schemas across calls and at access time, ignoring object key order.
  Exclude saved reads and expire
  each accessor on return.
- Pass plain proposals to `Turn.plugin_changes`. Rust rejects malformed
  proposals independently, intersects tool names and joins text in order.
  Bindings must use the same reduced catalog for inference, response handling
  and validation. Apply selection and projection before sizing.
  Keep original evidence in storage. A fresh, agreed direct answer passes
  normal output validation. Use `Turn.hook_changes` for repair and review.
  Revalidate a corrected read once. Review the public batch before dispatch.
  Keep approval separate. Charge retries against the existing steps and
  preserve answer-only restrictions. Interpret fields and compute any facts
  inside plugins.
- Pass an optional `maxSteps` beside `open` and `guidance` for a question.
  Rust counts generation steps, including corrections. Classification and
  compression leave the count unchanged. A completed or duplicate read on
  the last step allows one tool-free answer within the request and token limits.
- A `calls` reply may hold several independent lookups. Rust queues them,
  issues one `read` at a time and generates once after the last result, so
  earlier evidence is not replayed per lookup. Each lookup beyond the first
  also counts as a step. A read's `callIndex` (default 0) identifies its original
  validated arguments even when earlier calls were skipped. Changes must be
  proposed alone and are dropped from mixed replies.
- Each authorized action in the opening request maps its registered name to
  `{id}`. Pending and claimed actions require the same name and
  tool ID at recovery. The host owns consent.
- Bindings validate the action result and forward only its serialized
  `status` and `text` strings. Rust decides whether to use the public text.
- Rust maps stored receipts to SDK results on both completion and restore.
  Stored receipts, MCP and action logs retain `completed` and `declined`.
  The SDK reports `executed` and `rejected` so a chat reply remains distinct from a write.
- The host may send `approvalTimeoutMs` on `run` or `propose`. Rust sets
  the deadline when it issues an offer. A replacement offer inherits the
  duration. Restoring the same offer preserves its absolute deadline.
- Validate native values, check live permissions, perform I/O and compare the
  loaded storage version on each save. Require a committed claim before the
  subsequent operation. Restoring a claim without a receipt returns
  `outcome_unknown`. The host verifies the operation in its own service.
  Repeating a decision cannot dispatch another write.

Keep data definitions in `types.rs`, inference policy in `lib.rs` and its constants in `policy.rs`, tool
presentation in `catalog.rs`, chat input and response negotiation in `http.rs` and durable transitions in `thread.rs`.

## Binding checks

The default Rust build needs no Python. Maturin selects the python feature.
The private native feature builds a C library for Linux probes. See
[test/native/turn.h](../test/native/turn.h) for buffer ownership.

After `npm run setup`, run `test/native/check.sh` on Linux with PHP CLI and FFI,
a JDK, kotlinc and a C compiler. One fixture compares the catalog and every
turn command across Wasm, PyO3, PHP FFI and Kotlin/JNI, including a failed
save and a lost write receipt. The probes perform no model or business I/O.
PHP and Kotlin are internal interoperability tests only.
