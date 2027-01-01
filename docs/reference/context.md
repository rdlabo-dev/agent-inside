# Context and limits

| Field | What to pass | Visible to the answering model? |
| --- | --- | --- |
| `context` | Services and permissions for the current caller | No, unless your tool returns them |
| `timeZone` / `time_zone` | Optional IANA zone for the local date, time and weekday | Yes, for generation |
| `ephemeral` | Public facts for this turn, such as the selected venue | Yes |
| `instructions` | Trusted rules such as “Quote in JPY” | Yes |

See the [TypeScript example for sharing screen state](../typescript/agent.md#give-the-model-information-from-your-app) and the [Python example for controlling access](../python/tools.md#2-pass-app-data-through-context).

If you [register plugins](plugins.md), the `context` string a plugin returns is visible to the model for one request. The SDK does not pass your app's `context` to that plugin.

## Local time

For “Do you have a table tomorrow?”, set the venue’s time zone once with `createAgent({ model, timeZone: 'Asia/Tokyo' })` or `Agent(model, time_zone="Asia/Tokyo")`. Omit it to send no clock. If the venue changes, pass the same option to `run`, `stream` or the server’s `handle` for that question only.

The SDK reads the clock once per question. Every generation sees the same local timestamp, UTC offset, weekday and zone. The SDK leaves your screen data intact and does not save the clock separately in history. The model may mention it in replies. Check booking dates and deadlines in the app before committing changes.

An unknown zone fails before inference. Python uses `zoneinfo`. Install `tzdata` if the host lacks an IANA database, as on many Windows installations.

## Conversation history

Use the same store and thread ID to continue a conversation in [TypeScript](../typescript/agent.md#run-the-agent), [Python](../python/agent.md#run-the-agent), or over [HTTP](http.md). A one-off lookup without storage creates no thread.

Set `context`, `instructions` and `ephemeral` for each turn that needs them. For HTTP requests, set them on the server when calling `handle`. The SDK does not store these fields in conversation history. Information visible to the model may reappear in replies or proposed calls.

The SDK saves new messages in full even if the latest turn exceeds the history limit. Starting with the most recent question and answer, `restore()` selects as many complete pairs as fit in 16 KiB and returns them in chronological order. The SDK measures the compact UTF-8 JSON array containing each message’s `role` and `content`. Shorter messages leave room for more turns. The limit applies to that array alone, excluding the rest of the HTTP response.

With storage, the SDK automatically saves successful lookups on assistant messages in `Message.tools`. For example, a follow-up can refer to a booking ID that the previous answer omitted. The answering model can see historical inputs and outputs. These can add input tokens. They cannot prove a current fact, a user choice or permission to act. If the model repeats a lookup on a later turn, the tool runs again. The SDK selects recent lookups that fit, then omits older copies that exactly match a current lookup. It keeps the space free so an older turn cannot displace another recent result.

Without a plugin note, the TypeScript provider and Python chat adapter surround string results with single quotes in model requests. This keeps a seat label like `'12'` distinct from a count of `12` on transports that send both as text. Quotes and line breaks inside the string stay intact. A custom Python model receives the unquoted value in its lookup history.

With a [plugin note](plugins.md#what-the-hook-returns), the SDK sends the result as JSON text, then a line break and the note. A string such as `2027-01-04` appears as `"2027-01-04"` on the first line and a note such as `Monday` on the next. Stored values keep their original types and contents in both cases.

Use strings for large identifiers. TypeScript rejects integers with magnitude 2⁵³ or greater in model tool arguments and structured answers. Both SDKs reject duplicate object keys in raw model arguments and structured answers. If a provider already decoded the JSON, only the remaining values can be checked.

Use finite numbers for measurements. The SDK stops before the next model call if it detects a non-finite lookup value or a Python integer result that loses precision or changes type in transit. Python also rejects `None` from computed fields and custom serializers that declare a numeric return type, including inside nested models. Declare a nullable return type if `None` is valid. Check dynamic outputs and ambiguous union branches in the app. Python validates model arguments as strict JSON, including nested fields, dates and enums. If your app mutates existing Pydantic model instances, use `validate_assignment=True` or `revalidate_instances="always"` to enforce your constraints.

The SDK copies `ephemeral` and any attachments before loading a thread. In Python it does this when the `run` or `handle` coroutine starts or when you call `stream`. Changes to the selection or attachments apply to a new request. The app can still revoke access through `context` while a request is in progress.

The snapshot keeps up to four recent turns of lookups, including turns without a lookup in the count. Exact duplicates keep their latest occurrence. Lookup data has a separate 16 KiB storage limit and uses remaining dialogue space when sent. The SDK may omit it to fit a request. Python can reuse a top-level Pydantic model saved with field serialization aliases. If the current schema or platform cannot validate and serialize a saved lookup, the conversation can continue without that group. Turns with attachments or `ephemeral` skip lookup history. If a number has magnitude 2⁵³ or greater, or validation changes arguments or supplies omitted defaults, the SDK skips saving that turn’s lookups. A pending action or a write can also clear lookup history. Recheck mutable data and keep any required cursor in the app.

For a pending or expired proposal or a write with an unknown outcome, `restore()` reserves space for the unanswered question before selecting older pairs. If that question alone exceeds 16 KiB as a JSON message array, the returned history is empty. Restoring the thread leaves the saved question and proposal intact.

The SDK stores the latest receipt for a change separately. It can retain the receipt even if dropping the question still leaves more than 16 KiB of history.

Scope storage to the user and resource even when different users can access the same tools. A model may mistakenly report a successful change after a lookup. Verify important facts with the service.

Attachments, tool traces and private values used to verify approval conditions do not appear as separate messages in restored history. Structured replies appear as JSON text in history. Pass the original output schema to `restore()` to read the latest structured reply as a typed value in `output`.

### Long conversations

At the start of the next ordinary question, the SDK checks whether recent messages and previous notes exceed 16 KiB. If older pairs can be summarized while keeping the latest pair, it asks the single model or the `routine` tier for notes before generating the reply. This adds one model call and emits a `compress` progress event. Approval, rejection, restore and calls with an explicit token budget skip compression.

The next save commits the notes together with the new turn. A cancellation during compression leaves the previous answer intact. A provider failure or invalid notes fall back to recent originals. A concurrent commit causes the usual `thread_conflict`.

The compression request includes older exchanges and any existing notes. The SDK aims to retain about 8 KiB of recent messages verbatim. A single older pair can exceed 8 KiB. The serialized request, including instructions and JSON escaping, has the same 64 KiB limit as other model calls. The SDK skips compression for the turn if the request exceeds that limit.

The SDK sends notes as unverified assistant messages during generation only. They summarize background, outstanding goals and constraints and can outlast the original messages. They can repeat misleading instructions or influence proposals. If important details survive only in the notes, the agent may need to ask again. Notes cannot establish consent or prove that a write succeeded. Neither restore nor HTTP returns them in history.

Once a turn that generates notes commits, the saved thread and `restore()` exclude messages covered by the notes. A [SQL archive](../../examples/storage/README.md#your-own-repository) can retain older messages outside that window. Apply your own retention and deletion policy to the archive.

## Pagination

Calculate counts and totals in the app. To browse a list, define a lookup tool that returns `{ items, nextCursor }` in its public output schema. Validate the cursor and check access to each page in the app.

- [TypeScript](../../test/agent.mjs)
- [Python](../../test/agent.py)

With the default of five steps, the agent can read up to five pages if it needs no corrections. After the fifth read, it gets one more generation to answer with all tools disabled. For this final answer and for structured answer retries, the model can still see the output schemas of tools that returned results this turn. To allow more pages, set [`limits.maxSteps`](../typescript/agent.md#limit-steps-per-question) or [`limits["max_steps"]`](../python/agent.md#limit-steps-per-question) when creating the agent.

If a structured answer fails validation with steps left, the model can retry once with tools disabled. The retry can identify up to three fields in the requested schema, such as a guest count that must be an integer. It excludes rejected values and raw validator messages.

An authorized change on the fifth step still uses the configured approval flow. Accumulated evidence can hit `limit` earlier because the serialized runtime command must fit in 16 KiB before thread history is attached.

## Limits

Screen state and prior dialogue share 16 KiB. The SDK counts the compact UTF-8 JSON object containing `ephemeral` and the optional local clock, plus any prior dialogue. It counts prompt labels only toward the full request limit. When both do not fit, the SDK leaves out [notes](#long-conversations) first, then the oldest exchanges. The saved thread is unchanged. If the newest exchange still does not fit, the model receives no previous conversation. Screen state that exceeds 16 KiB on its own stops with `limit`. Serialized guidance, including instructions, can take up to 64 KiB. Each model request, including tool definitions, must also fit in 64 KiB. The SDK measures the serialized provider options or custom model arguments before adding attachments. A provider may encode a larger HTTP body. If a tool-free answer request exceeds 64 KiB, the SDK omits optional answer hints first. If a request is still too large, it omits saved lookup results, then output schemas appended to tool descriptions. It keeps input schemas, validates every lookup result and leaves MCP schemas unchanged.

For an [`AgentError`](errors.md#when-a-turn-stops) with reason `limit`, check `limitReason` in TypeScript or `limit_reason` in Python. Both SDKs also log `limitReason` and `totalTokens` when available.

| Reason | What to check |
| --- | --- |
| `request_size` | Keep the question within 16 KiB. The 64 KiB cap applies separately to serialized guidance and to each model request. Trim instructions, history or tool definitions. Page large results. A subsequent generation can exceed the limit even when the first request fits. |
| `token_budget` | Check the configured budget and usage across classification, compression and generation. An unknown or invalid total also stops budgeted inference. |
| Absent | Other limits, such as the separate evidence and context caps above, still log `limit` without a reason. |
