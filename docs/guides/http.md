# HTTP

One authenticated POST route handles a new question, a follow-up, a decision or a request to recover a lost reply. Use storage to reopen a thread across requests.

The app authenticates the caller, handles CSRF protection and authorizes access to each thread before loading it. Build `context` on the server.

## TypeScript

Return a Fetch response from an authenticated route. For example, in Hono, use the context supplied by your middleware.

```ts
app.post('/chat', c => agent.handle(c.req.raw, { context: c.get('context') }))
```

On Workers the `workerd` package condition selects a static Wasm import. For a manual bundle, enable that condition and include the imported `.wasm` as a compiled module.

## Python

In an authenticated ASGI HTTP route, pass the request and the caller's context to the agent.

```python
await agent.handle(scope, receive, send, context=context)
```

See the [ASGI example](../../test/app_http.py) for JSON and streaming responses.

## Requests

Set `Content-Type: application/json`. Send UTF-8 JSON up to 64 KiB. Larger bodies return 413. Invalid messages return 400 before streaming begins. Use only the fields shown below and pass UUIDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

| Request | JSON body |
| --- | --- |
| Ask | `{ "question": "A table for four?" }` |
| Continue | `{ "threadId": "...", "question": "How about six?" }` |
| Restore | `{ "threadId": "...", "restore": true }` |
| Decide | `{ "threadId": "...", "actionId": "...", "approved": true }` |

Bind each decision to the offer on screen. Clients cannot supply context or spending limits.

## Responses

A read without storage can return just the answer and finish reason.

```json
{"finishReason":"completed","text":"19:00"}
```

With storage, `handle` returns `threadId` once the thread is saved, even for reads. Send that ID with a follow-up. If the first turn stops before saving, omit the ID on retry.

### Waiting for approval

Show the full `interrupt` and keep the top-level `actionId` for the decision. The following [ASGI example](../../test/app_http.py) uses shortened IDs.

```json
{
  "finishReason": "interrupted",
  "text": null,
  "threadId": "...",
  "totalTokens": 8,
  "actionId": "...",
  "interrupt": {
    "summary": "Seats?",
    "changes": { "guests": 4 },
    "expiresAt": 1797927492855
  }
}
```

### After approval

`actionStatus` confirms whether the write succeeded. JSON and SSE include `actionId` only while a decision is pending.

```json
{
  "finishReason": "completed",
  "text": "Reserved 4",
  "threadId": "...",
  "totalTokens": 0,
  "actionStatus": "completed"
}
```

## Streaming

Request `text/event-stream` for progress events followed by a result. The handler respects `Accept` weights and defaults to JSON. If neither format is acceptable it returns 406 before running the agent.

A disconnect stops the client waiting. In Fetch, cancellation before dispatch prevents the write. Once execution starts, the server still records its receipt. [Restore an uncertain write](../concepts/recovery.md) before offering another change.

## Limits

The runtime limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. See [request context](context.md#limits).

A host may set `tokenBudget` or `token_budget` per request. The SDK reports `totalTokens` or `total_tokens` when the provider supplies usage. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.
