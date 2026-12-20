# Serve chat over HTTP

Use the [public table lookup](README.md) and a server-side model in an authenticated
POST route. Reuse the agent across requests. Install Starlette with `python -m pip install starlette`.
The SDK handler rejects extra fields and bodies over 1 MiB.
See the [shared JSON and SSE contract](../sdk-differences.md#shared-http-contract).

## Ask once

Save this beside `first.py`. The Starlette lifespan opens the model client
once and closes it on shutdown. Mount the route behind your authentication
middleware. POST `{"message":"A table for four tonight?"}` as JSON. Expect 7 and 8 pm
in `data.text` and `null` in `meta.threadId`. This lookup saves no history.

```python
from contextlib import asynccontextmanager
from starlette.applications import Starlette
from starlette.routing import Route
from agent_inside import Agent
from first import connect, tools

@asynccontextmanager
async def lifespan(app):
    async with connect() as model:
        app.state.agent = Agent(model, tools=tools)
        yield

async def chat(request):
    return await request.app.state.agent.handle(request, thread_id=False)

app = Starlette(lifespan=lifespan, routes=[Route("/chat", chat, methods=["POST"])])
```

## Continue a chat

Replace `chat` above the route registration. Attach your session to `request.state.session` in middleware. Keep one server session entry
per chat and serialize requests. Start with no ID. Send the first question
again, then `{"message":"For six?"}`. Expect only 8 pm and the same thread ID.
Use JSON for both requests.

```python
async def chat(request):
    session = request.state.session
    response = await request.app.state.agent.handle(request, thread_id=session.thread_id)
    if response.status_code == 404:
        session.thread_id = None
    elif session.thread_id is None and response.status_code == 200:
        session.thread_id = response.headers["X-Thread-Id"]
    return response
```

Initialize `session.thread_id` to `None`. A 404 clears a stale ID.
Let the user start again. Do not replay the message. For persistence across
restarts, [attach a store and bind the owner](conversations.md#persist-a-conversation).

## Share one agent

For [messages and decisions](#confirm-a-change) on one route, apply approval
permissions and CSRF protection to both. Load the current membership and
selected venue and booking on every request. If any changes, clear the ID
and hide the previous transcript. Use a new membership revision on reissue.
Keep the session locked until the response completes.

In `lifespan` replace the lookup agent with the [versioned booking agent](confirmation.md#register-once-decide-per-request).
Store it on `app.state.agent`. Replace `chat` with the following handler.
Have middleware set `request.state.booking` to a fresh context with the
authorized booking service and permissions. Generate and persist a unique
`operation_id` on the server for each new message. For a decision, load the
pending operation ID for that chat, including after a revised preview.

```python
async def chat(request):
    session = request.state.session
    ctx = request.state.booking
    response = await request.app.state.agent.handle(
        request, thread_id=session.thread_id,
        scope=[session.tenant_id, session.user_id, ctx.venue_id, ctx.booking_id, ctx.membership_revision],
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
first turn without a saved checkpoint can leave a stale ID. Handle the
next 404 as [above](#continue-a-chat).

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
`ctx.operation_id` to prevent duplicate writes.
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
