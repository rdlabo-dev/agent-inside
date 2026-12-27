# HTTP protocol

[Set up a route](../examples/http.md)

## Requests

Set `Content-Type: application/json`. Send UTF-8 JSON up to 64 KiB. Use only the fields shown below and pass IDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

| Request | JSON body |
| --- | --- |
| Question | `{ "question": "Do you have a table for four?" }` |
| First question with a caller-generated UUID | `{ "question": "Do you have a table for four?", "newThreadId": "00000000-0000-4000-8000-000000000001" }` |
| Follow-up | `{ "threadId": "...", "question": "What about six?" }` |
| Restore | `{ "threadId": "...", "restore": true }` |
| Approve | `{ "actionId": "...", "action": "approve" }` |
| Reject | `{ "actionId": "...", "action": "reject" }` |

Use the ID of the displayed proposal as `actionId`. Set `action` to `"approve"` or `"reject"` after an explicit choice. Clients cannot supply context or spending limits.

To recover a lost first reply over JSON or SSE, persist a fresh UUID before sending the question with `newThreadId`. This requires scoped storage. Only a question can include this field. Combining it with `threadId` or sending an invalid UUID returns HTTP 400 before streaming.

If the reply is lost, send `{ "threadId": "...", "restore": true }` with that UUID. Check the saved question and any receipt. A second creation of the same saved ID returns HTTP 409 or an SSE `thread_conflict` error. A lookup can conflict while the first request is still running. Verify any possible write before retrying.

## Responses

A successful read without storage returns `status` and the answer in `output`.

```json
{"status":"completed","output":"19:00"}
```

With storage, `handle` returns `threadId` once the thread is saved, even for reads. Send that UUID with follow-up questions.

Send `restore: true` with the same UUID to reopen a saved conversation, including on a read-only agent. Authorize access to the conversation before selecting storage. The caller receives retained user messages and assistant replies in both JSON and SSE. A non-UUID `threadId` returns HTTP 400 before streaming begins.

```json
{
  "threadId": "00000000-0000-4000-8000-000000000001",
  "status": "completed",
  "output": "19:00",
  "history": [
    { "role": "user", "content": "What times are available?" },
    { "role": "assistant", "content": "19:00" }
  ]
}
```

Only restore includes `history`. See [what is retained](context.md#conversation-history) before rendering messages. A restored output can already appear as the last assistant message. If the latest pair exceeds the history limit, `history` is empty and `output` still contains the completed reply. HTTP returns structured replies as JSON text.

### Pending approval

When `status` is `pending`, show the summary, changes, any warnings and the expiry. Keep the displayed `actionId` for the decision. The following [ASGI example](../../test/app_http.py) uses shortened IDs.

```json
{
  "status": "pending",
  "threadId": "...",
  "actionId": "...",
  "toolId": "booking.update",
  "summary": "Change the number of guests?",
  "changes": { "guests": 4 },
  "warnings": ["Nonrefundable"],
  "expiresAt": 1797927492855
}
```

### After approval

Only `executed` confirms the write. If the user rejects the proposal, the status is `rejected`. If the SDK confirms that no change was made, the status is `not_executed`.

When no current result is available, restore returns the retained history with `status: null`. For `outcome_unknown`, use the host SDK’s restore method to obtain the action ID and verify the original receipt before retrying. HTTP and SSE omit the ID for this status. JSON and SSE include `actionId` on pending proposals and on restored receipts. Compare it with the submitted ID when recovering a lost reply.

```json
{
  "status": "executed",
  "output": "Booked for four guests",
  "threadId": "..."
}
```

## HTTP status codes

Check `status` on HTTP 200 to distinguish replies, proposals and receipts. Request checks run before streaming begins.

| Status | Meaning | Response format |
| --- | --- | --- |
| 400 | Invalid JSON or message fields, including an empty question | JSON and SSE |
| 405 | Method other than POST | JSON and SSE |
| 406 | `Accept` allows neither JSON nor SSE | JSON and SSE |
| 409 | `thread_conflict` | JSON |
| 413 | Body exceeds 64 KiB | JSON and SSE |
| 415 | Unsupported `Content-Type` | JSON and SSE |
| 422 | `limit` or `max_steps` | JSON |
| 500 | Turn failed to start or run | JSON |

A 422 response means the turn reached a processing limit. Adjust the request or budget before retrying. Waiting for a rate limit to reset will not help. If the body exceeds 64 KiB, the handler returns 413 before starting the turn.

A [stopped turn](errors.md#when-a-turn-stops) returns a JSON object. Examples are `{"error":"thread_conflict"}`, `{"error":"limit","limitReason":"token_budget"}`, `{"error":"max_steps"}` and `{"error":"error"}`. For `limit`, `limitReason` can be `request_size`, `token_budget` or absent. A 500 response omits internal details. Request errors such as 400 and 413 have empty bodies.

## Streaming

Send `Accept: text/event-stream` for progress updates, live text chunks and a final reply. The handler respects `Accept` weights and defaults to JSON. A simple exchange can look like this.

```text
event: progress
data: {"stage":"generate"}

event: text
data: "19:00"

event: result
data: {"status":"completed","output":"19:00"}
```

Each `progress` event carries a JSON object. Read its `stage` to identify the current step. The stages are `compress` (when the SDK [summarizes previous turns](context.md#long-conversations)), `generate`, `tool` (while the model selects or builds a tool call), `read` and `preview`. For `tool`, `read` and `preview`, the object can also include the authorized tool’s description, for example `{"stage":"tool","description":"List open tables"}`.

Live `text` chunks stream only for read-only or tool-free turns without a structured `output` schema. HTTP requests reject attachment fields. In the direct SDK streaming API, answers with attachments buffer because a provider can reject unsupported files only when it finishes. If the model emits preamble text before starting a tool call, or stops early, the handler sends `event: reset` (`data: null`) so the client clears the draft before the `tool` stage or the terminal event. Turns with authorized actions buffer answer text and deliver the reply in `event: result`.

Once streaming starts, the HTTP status stays 200. Handle both terminal events. A successful `result` contains the same JSON as above and is always authoritative over earlier `text` chunks. An `error` event carries the same error object as JSON, including the limit reason when available.

Disconnecting stops the client from waiting. In Fetch and ASGI, cancellation before execution can prevent a write. Once execution starts, the server continues through receipt storage. A process crash or storage failure can leave the outcome uncertain. [Recover the original write](errors.md#when-the-outcome-is-unknown) before proposing another change.

## Limits

The runtime limits questions to 16 KiB and serialized model requests to 64 KiB before attachments. The host sets attachment limits. Check the [turn log](context.md#limits) for limit details and token counts.

Each question uses the step limit set when the host created the agent ([TypeScript](../typescript/agent.md#limit-steps-per-question), [Python](../python/agent.md#limit-steps-per-question)). The default is five. A client that sends `limits` or `maxSteps` in the request body receives HTTP 400.

A host may set `tokenBudget` or `token_budget` per request. Each model request counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.
