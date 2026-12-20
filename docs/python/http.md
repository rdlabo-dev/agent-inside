# Serve chat over HTTP

See the [shared JSON and SSE contract](../sdk-differences.md#shared-http-contract) for both SDKs.

With Starlette installed, call `agent.handle` in an authenticated POST route. Send a JSON object with just a `message`
string. The adapter rejects bodies over 1 MiB and extra fields. Choose SSE
with `Accept: text/event-stream`. Only the final event contains the answer.

## Share one agent

```python
async def chat(request):
    session = request.state.session
    options = {} if session.thread_id is None else {"thread_id": session.thread_id}
    return await agent.handle(
        request, scope=[session.tenant_id, session.user_id],
        context=request.state.shop, **options,
    )
```

Omit `thread_id` for a new chat. For the next request, save `meta.threadId`
from the completed reply or approval prompt. A trusted scope is required
with a configured store. Keep one ID per chat and serialize session updates.
For one question without saving history, pass `thread_id=None` on an
unversioned agent.

Use the server's [remaining token count](usage.md) as `limits["token_budget"]`
when limiting a run. Use `thread.run` or `thread.run_streamed` directly
if your application needs to record usage before projecting a public reply.

When `meta.interrupt` is present, display its summary, changes and warnings. Send the guest’s
explicit decision to a separate authenticated route that [reopens the
thread](conversations.md#resume-an-action) and resumes with `meta.interrupt.interruptId`.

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
