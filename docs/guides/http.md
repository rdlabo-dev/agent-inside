# HTTP

Use one authenticated POST route. In TypeScript return `agent.handle(request, { context })`. In Python await `agent.handle(scope, receive, send, context=context)` from an ASGI HTTP route. Authorize each thread against the current owner in the scoped store before loading it. The host owns authentication and CSRF protection. Reopening across requests requires storage.

## TypeScript

For a Hono app on Workers, mount the agent inside the authenticated route. Use `app.post('/chat', c => agent.handle(c.req.raw))`. The `workerd` package condition selects a static Wasm import. If you bundle manually, enable that condition and include the imported `.wasm` as a compiled module.

## Python

See the [ASGI example](../../test/app_http.py) for JSON and streaming responses.

## Requests

Send UTF-8 JSON up to 64 KiB. Larger bodies return 413. Invalid messages return 400 before streaming begins. Use only the fields shown below and pass UUIDs back unchanged. Both SDKs trim questions like JavaScript `String.trim()` and reject empty questions.

| Request | JSON body |
| --- | --- |
| Ask | `{ "question": "A table for four?" }` |
| Continue | `{ "threadId": "...", "question": "How about six?" }` |
| Restore | `{ "threadId": "...", "restore": true }` |
| Decide | `{ "threadId": "...", "actionId": "...", "approved": true }` |

Use the returned `threadId`. If a first request stops before saving anything, retry without an ID. JSON and SSE expose the action ID only with a pending interrupt, at the top level. Bind the decision to the displayed offer. Clients cannot supply context or spending limits.

## Streaming

Request `text/event-stream` for progress followed by a result. The handler respects `Accept` weights, defaults to JSON and returns 406 before running the agent if neither format is acceptable. Disconnecting stops waiting for the answer. In Fetch, cancellation before dispatch prevents the write. Once execution starts, the server still records its receipt. Always restore an uncertain write before offering another change.

## Limits

Rust limits questions to 16 KiB and serialized model requests to 64 KiB before adding attachments. Enforce attachment limits in the host. See [models](../README.md#models-and-structured-output).

A host may set `tokenBudget` or `token_budget` per request. The SDK reports `totalTokens` or `total_tokens` when the provider supplies usage. Each generation and review counts. A configured budget stops the next model request when exhausted or when a provider reports missing, negative, fractional or unsafe token counts. An individual response may exceed the remaining allowance.
