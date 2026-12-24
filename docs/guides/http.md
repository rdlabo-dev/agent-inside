# HTTP

One authenticated POST route handles a new question, a follow-up, a decision or a request to recover a lost reply. To continue a conversation across requests, configure thread storage in [TypeScript](../typescript/storage.md) or [Python](../python/storage.md).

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

## Ask a question

Send this JSON to the authenticated route with `Content-Type: application/json`.

```json
{ "question": "A table for four tonight?" }
```

With the Quick Start lookup, a completed reply should offer 19:00 and 20:00. To ask “What about six?”, send the returned `threadId` with the new question to the same route. Keep the caller’s storage scope the same.

[Requests, responses, streaming and limits](../reference/http.md)
