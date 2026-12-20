# Serve chat over HTTP

See the [shared JSON and SSE contract](../sdk-differences.md#shared-http-contract) for both SDKs.

With Starlette installed, use one authenticated POST route for messages and
explicit decisions. The adapter rejects extra fields and bodies over 1 MiB.

## Share one agent

Pass the session’s thread ID directly. Omit it or pass `None` to start a
chat. Derive scope and permissions from the authenticated session on every
request. Use one session entry per chat and serialize updates.

Use the [versioned agent](confirmation.md#register-once-decide-per-request).
Have middleware set `request.state.booking` to a fresh context with the
authorized booking service and permissions. Generate and persist a unique
`operation_id` on the server for each new message. For a decision, load the
pending operation ID for that chat, including after a revised preview.

```python
async def chat(request):
    session = request.state.session
    ctx = request.state.booking
    response = await agent.handle(
        request, thread_id=session.thread_id,
        scope=[session.tenant_id, session.user_id],
        context=ctx, run_id=ctx.operation_id,
    )
    if response.status_code == 404:
        session.thread_id = None
    elif session.thread_id is None and response.status_code == 200:
        session.thread_id = response.headers["X-Thread-Id"]
    return response
```

The first response supplies the new ID in `X-Thread-Id`. With
`Accept: text/event-stream`, this ID is provisional until the final
`reply` event. Wait for that reply before sending another turn. A failed
first turn without a saved checkpoint can leave a stale ID. If the next
request returns 404, clear that ID and return the error. Let the user
start a new chat. Never replay the request automatically.

For one question without saved history, pass `thread_id=False` to an
unversioned agent. Use a stored thread for [approval](#confirm-a-change).

Use the server's [remaining token count](usage.md) as `limits["token_budget"]`
when limiting a run. Use `thread.run` or `thread.run_streamed` directly
if your application needs to record usage before projecting a public reply.

## Confirm a change

Send `{"message":"Change my booking to three guests."}`. On a versioned
agent with actions, show the full preview in `meta.interrupt`. After an
explicit click, POST exactly `{"interruptId":"…","approved":true}` or
the same object with `false` to the same route. Use the displayed ID.
A changed preview requires a fresh click. The decision returns JSON even
when the client requests SSE. The [TypeScript client](../typescript/headless-ui.md#connect-one-endpoint)
handles both formats.

For the [booking action](tools.md#preview-a-change), `run_id` identifies
the initial run. Decisions resume the saved run. The service uses the matching
`ctx.operation_id` to prevent duplicate writes. For a public lookup alone,
omit both `context` and `run_id`.
If you need both IDs before dispatch, [start the thread explicitly](execution.md).

Apply approval permissions to this route. If your app requires additional
checks on a separate route, accept messages only on the chat route and
call [thread.resume](conversations.md#resume-an-action) after those checks.

## Handle errors

Check the HTTP status before reading the stream. Until progress starts,
even an SSE request can return a JSON error with a stable `code` and a
display `message`. After progress starts, the final SSE `error` event
includes both fields and a numeric `status`. Handle the code directly.

| Status | Code | Next step |
| --- | --- | --- |
| 404 | `thread_not_found` | Clear the stale ID for this chat. Let the user start a new conversation. |
| 409 | `thread_conflict` | Check for a pending decision or a turn to recover. |
| 422 | `exhausted` | Ask for clarification or review the step limit. |
| 429 | `budget_exceeded` | Check the available allowance. |
| 429 | `rate_limited` | Wait before trying again. |
| 503 | `unavailable` | Check provider availability. |
| 500 | `internal_error` | Inspect the application and check for a pending operation before retrying. |

An unknown ID and a conversation belonging to a different owner both
return 404. An application exception such as a storage permission failure
returns 500 without disclosing the exception message. Keep the session ID
on these failures so the host can recover the turn.

## Choose public fields

For a typed result, supply `output` and a synchronous `serialize` function
that selects a public JSON value in `data`. The [inventory example](../../examples/python/screen.py)
demonstrates the same stock card in both formats. To render a draft, pass
`serialize_proposal=lambda draft: draft["args"]` only when every argument is
public. Otherwise select individual fields. By default no draft values
leave the server. Authentication, rate limits
and app-specific request parsing belong to the host. Use `run` or `run_streamed`
directly for a custom request body.
