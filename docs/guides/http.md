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

Set `Content-Type: application/json`. Send UTF-8 JSON up to 64 KiB. Use only the fields shown below and pass UUIDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

| Request | JSON body |
| --- | --- |
| Ask | `{ "question": "A table for four?" }` |
| Continue | `{ "threadId": "...", "question": "How about six?" }` |
| Restore | `{ "threadId": "...", "restore": true }` |
| Approve | `{ "approve": "..." }` |
| Reject | `{ "reject": "..." }` |

Use the displayed action ID as the value of `approve` or `reject`. For older UUID offers, send `{ "threadId": "...", "actionId": "...", "approved": true }` with the explicit decision. Clients cannot supply context or spending limits.

## Responses

A read without storage can return just the answer and finish reason.

```json
{"finishReason":"completed","text":"19:00"}
```

With storage, `handle` returns `threadId` once the thread is saved, even for reads. Send that ID with a follow-up. If the first turn stops before saving, omit the ID on retry.

### Waiting for approval

When `finishReason` is `pending`, show the summary, changes, any warnings and the expiry. Keep the displayed `actionId` for the decision. The following [ASGI example](../../test/app_http.py) uses shortened IDs.

```json
{
  "finishReason": "pending",
  "text": null,
  "threadId": "...",
  "totalTokens": 8,
  "actionId": "...",
  "toolId": "booking.update",
  "summary": "Seats?",
  "changes": { "guests": 4 },
  "warnings": ["Non-refundable"],
  "expiresAt": 1797927492855
}
```

### After approval

`actionStatus` confirms whether the write succeeded. JSON and SSE include `actionId` on pending offers and on restored receipts. Compare it with the submitted ID when recovering a lost reply.

```json
{
  "finishReason": "completed",
  "text": "Reserved 4",
  "threadId": "...",
  "totalTokens": 0,
  "actionStatus": "completed"
}
```

## HTTP status codes

Check `finishReason` even on HTTP 200. A turn can pause for approval or end with an error. Request checks run before streaming begins.

| Status | Meaning | Applies to |
| --- | --- | --- |
| 400 | Invalid JSON or message fields, including a blank question | JSON and SSE |
| 405 | Method other than POST | JSON and SSE |
| 406 | `Accept` allows neither JSON nor SSE | JSON and SSE |
| 409 | `thread_conflict` | JSON |
| 413 | Body exceeds 64 KiB | JSON and SSE |
| 415 | Unsupported `Content-Type` | JSON and SSE |
| 429 | Runtime limit (`limit`) | JSON |
| 500 | Uncaught dispatch failure | JSON |

Only 409 and 429 in this table include a JSON body. Other errors listed here have an empty body.

## Streaming

Send `Accept: text/event-stream` for progress updates and a final reply. The handler respects `Accept` weights and defaults to JSON. A simple exchange can look like this.

```text
event: progress
data: "generate"

event: result
data: {"finishReason":"completed","text":"19:00"}
```

Once streaming starts, the status stays 200. Read `finishReason` on the `result` event for `thread_conflict` or `limit`. An uncaught dispatch failure emits `error` with `{"finishReason":"error"}` instead of `result`.

A disconnect stops the client waiting. In Fetch and ASGI, cancellation before dispatch prevents the write. Once execution starts, the server continues through receipt storage. A process shutdown or storage failure can still leave the outcome uncertain. [Restore an uncertain write](recovery.md) before offering another change.

## Limits

The runtime limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. JSON and SSE results with `finishReason: "limit"` can include [`limitReason`](context.md#limits) (`request_size` or `token_budget`).

A host may set `tokenBudget` or `token_budget` per request. HTTP responses use `totalTokens` in both languages when usage is available. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.
