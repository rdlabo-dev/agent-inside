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

In the browser, use the same authenticated route for both questions. Include your app’s CSRF header when required. This client handles a read-only chat with storage.

```js
async function ask(question, threadId) {
  const response = await fetch('/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, threadId }),
  })
  if (response.status === 409) throw new Error('Reopen the conversation')
  if (!response.ok) throw new Error(`Chat failed (${response.status})`)
  const reply = await response.json()
  if (reply.status !== 'completed' || !reply.threadId) throw new Error('Expected a saved reply')
  return reply
}

const first = await ask('A table for four tonight?')
console.log(first.output) // 19:00 and 20:00
const next = await ask('What about six?', first.threadId)
console.log(next.output) // 20:00
```

Keep the returned thread ID with the selected conversation. Clear it when the guest starts a new chat. If you add actions, [handle pending offers](../reference/http.md#waiting-for-approval) before displaying the answer.

[Requests, responses, streaming and limits](../reference/http.md)
