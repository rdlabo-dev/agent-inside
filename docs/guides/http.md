# HTTP

One authenticated POST route handles a new question, a follow-up, a decision or a request to recover a lost reply. To continue a conversation across requests, configure thread storage in [TypeScript](../typescript/approval.md#thread-storage) or [Python](../python/approval.md#thread-storage).

The app authenticates the caller, handles CSRF protection and authorizes access to each thread before loading it. Build `context` on the server.

## TypeScript

Return a Fetch response from an authenticated route. For example, in Hono, use the context supplied by your middleware.

```ts
app.post('/chat', c => agent.handle(c.req.raw, { context: c.get('context'), storage: c.get('storage') }))
```

For JSON responses, an aborted Fetch request can reject with the signal’s reason before or during dispatch. Restore a pending action before retrying a write.

On Workers the `workerd` package condition selects a static Wasm import. For a manual bundle, enable that condition and include the imported `.wasm` as a compiled module.

## Python

In an authenticated ASGI HTTP route, pass the request and the caller's context to the agent.

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

See the [ASGI example](../../test/app_http.py) for JSON and streaming responses.

## Requests

Set `Content-Type: application/json`. Send UTF-8 JSON up to 64 KiB. Use only the fields shown below and pass IDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

| Request | JSON body |
| --- | --- |
| Ask | `{ "question": "A table for four?" }` |
| Continue | `{ "threadId": "...", "question": "How about six?" }` |
| Restore | `{ "threadId": "...", "restore": true }` |
| Approve | `{ "actionId": "...", "action": "approve" }` |
| Reject | `{ "actionId": "...", "action": "reject" }` |

Use the ID of the displayed offer as `actionId`. Set `action` to `"approve"` or `"reject"` after an explicit choice. Clients cannot supply context or spending limits.

## Responses

A successful read without storage returns `status` and the answer in `output`.

```json
{"status":"completed","output":"19:00"}
```

With storage, `handle` returns `threadId` once the thread is saved, even for reads. Send that UUID with follow-up questions. If the first turn stops before saving, omit the ID on retry.

Send `restore: true` with the same UUID to reopen a saved conversation, including on a read-only agent. Authorize access to the conversation before selecting storage. The caller receives retained user messages and assistant replies in both JSON and SSE. A non-UUID `threadId` returns HTTP 400 before streaming begins.

```json
{
  "threadId": "00000000-0000-4000-8000-000000000001",
  "status": "completed",
  "output": "19:00",
  "history": [
    { "role": "user", "content": "When is a table available?" },
    { "role": "assistant", "content": "19:00" }
  ]
}
```

Only restore includes `history`. See [what is retained](recovery.md#restore-the-operation) before rendering messages. A restored output can already appear as the last assistant message.

### Waiting for approval

When `status` is `pending`, show the summary, changes, any warnings and the expiry. Keep the displayed `actionId` for the decision. The following [ASGI example](../../test/app_http.py) uses shortened IDs.

```json
{
  "status": "pending",
  "threadId": "...",
  "actionId": "...",
  "toolId": "booking.update",
  "summary": "Seats?",
  "changes": { "guests": 4 },
  "warnings": ["Non-refundable"],
  "expiresAt": 1797927492855
}
```

### After approval

Only `executed` confirms the write. A refusal returns `rejected`. A confirmed non-write returns `not_executed`. When no current result is available, restore returns the retained history with `status: null`. For `outcome_unknown`, verify the original receipt before retrying. JSON and SSE include `actionId` on pending offers and on restored receipts. Compare it with the submitted ID when recovering a lost reply.

```json
{
  "status": "executed",
  "output": "Reserved 4",
  "threadId": "..."
}
```

## HTTP status codes

Check `status` on HTTP 200 to distinguish replies, offers and receipts. Request checks run before streaming begins.

| Status | Meaning | Applies to |
| --- | --- | --- |
| 400 | Invalid JSON or message fields, including a blank question | JSON and SSE |
| 405 | Method other than POST | JSON and SSE |
| 406 | `Accept` allows neither JSON nor SSE | JSON and SSE |
| 409 | `thread_conflict` | JSON |
| 413 | Body exceeds 64 KiB | JSON and SSE |
| 415 | Unsupported `Content-Type` | JSON and SSE |
| 422 | `limit` or `max_steps` | JSON |
| 500 | Turn or dispatch failure | JSON |

For 422, adjust the request or budget before retrying. The turn reached a processing limit. Waiting for a rate limit to reset will not resolve it. A request body over 64 KiB still returns 413 before the turn starts.

A [stopped turn](recovery.md#stopped-turns) returns a JSON object. Examples are `{"error":"thread_conflict"}`, `{"error":"limit","limitReason":"token_budget"}`, `{"error":"max_steps"}` and `{"error":"error"}`. For `limit`, `limitReason` can be `request_size`, `token_budget` or absent. A 500 response omits internal details. Request errors such as 400 and 413 have empty bodies.

## Streaming

Send `Accept: text/event-stream` for progress updates and a final reply. The handler respects `Accept` weights and defaults to JSON. A simple exchange can look like this.

```text
event: progress
data: "generate"

event: result
data: {"status":"completed","output":"19:00"}
```

An optional `compress` progress event precedes `generate` when the SDK [summarizes earlier turns](context.md#long-conversations).

Once streaming starts, the HTTP status stays 200. Handle both terminal events. A successful `result` contains the same JSON as above. An `error` event carries the same error object as JSON, including the limit reason when available.

A disconnect stops the client waiting. In Fetch and ASGI, cancellation before dispatch prevents the write. Once execution starts, the server continues through receipt storage. A process shutdown or storage failure can still leave the outcome uncertain. [Restore an uncertain write](recovery.md) before offering another change.

## Limits

The runtime limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. Check the [turn log](context.md#limits) for limit details and token counts.

A host may set `tokenBudget` or `token_budget` per request. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.
