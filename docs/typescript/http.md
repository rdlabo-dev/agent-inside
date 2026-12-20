# Serve chat over HTTP

Use one authenticated POST route for messages and explicit approval decisions.
Start with the [table lookup](README.md) or the [versioned booking agent](confirmation.md#register-once-decide-per-request).
Only a versioned agent with a resumable action and an existing thread accepts decisions.

## Share one agent

Reuse the agent across requests. Authenticate the caller, check request size and
apply the same permissions and CSRF protection you require for approval.
Derive `scope` and fresh `context` on the server. Keep a session entry per chat.

For the booking example, run the following handler under a session lock.
Hold the lock from reading the ID through saving it, even on the first request.
The first response uses JSON so a failed stream cannot leave a provisional ID.

```ts
type ChatSession = { threadId?: string };
export async function chat(
  request: Request, session: ChatSession,
  scope: readonly [string, ...string[]], context: BookingContext['context'],
) {
  const { threadId } = session;
  if (threadId === undefined) {
    const headers = new Headers(request.headers);
    headers.set('Accept', 'application/json');
    request = new Request(request, { headers });
  }
  const response = await agent.handle(request, { threadId, scope, context });
  if (response.status === 404) delete session.threadId;
  if (threadId === undefined && response.ok) {
    const id = response.headers.get('X-Thread-Id');
    if (id) session.threadId = id;
  }
  return response;
}
```

Send `{"message":"Change my booking to three guests."}`. Show the preview
in `meta.interrupt`. After an explicit click, POST `{"interruptId":"…","approved":true}`
or use `false` to decline. Use the displayed ID. A changed price requires
a fresh click. See the [browser loop](headless-ui.md#connect-one-endpoint).

| Goal | `threadId` |
| --- | --- |
| Start a conversation | Omit it or pass `undefined` |
| Continue or decide | Pass the ID from the server session |
| Ask once without history | Pass `null` on an unversioned agent |

If approval needs a separate route, use `thread.run(request, { context })` for
messages and call `thread.resume` after the additional checks on the other route.
To inspect usage before returning a response, use the same lower-level methods
and [record usage](usage.md) on every outcome. Pass `limits.tokenBudget` on each run.

## Stream progress

Request `text/event-stream` for later messages. The client must also accept
JSON errors before the stream opens. Once open, expect progress followed by
a final `reply` or `error`. Keep the session lock until the stream settles.
Cancellation signals the run. See the [route example](../../examples/typescript/server.mjs)
and [shared response format](../sdk-differences.md#shared-http-contract).

Requests on the same thread wait in submission order, including while
the first POST body is being read. Cancelling a queued POST returns HTTP
499 without reading its body or advancing the queue. Set a body read
timeout on your server to bound how long the first request can wait.

For [attachments](client-input.md), verify the actual bytes before model use.
The standard handler rejects extra body fields. For [custom requests](screen.md#custom-requests),
validate application fields separately and keep permissions and limits server-side.

## Per-user tool permissions

Derive `scope` from the authenticated session on every request, including
approval and recovery. Include tenant, user, selected resource and a membership
revision that changes on revocation or reissue. Bind a new handle for each request.

Pass a private object for a snapshot or a function for changing access.
Core calls the function after acquiring the lock, then rechecks availability
before dispatch. Return `null` to deny the turn, including when the same tools
would now operate on different records. The original services stay bound for
the turn.

```ts
const { tenantId, userId, shopId, revision } = session;
const scope = [tenantId, userId, shopId, revision] as const;
const context = async () => {
  const member = await membership(tenantId, userId, shopId);
  return member?.revision === revision ? member.services : null;
};
return agent.handle(request, { threadId: session.threadId, scope, context });
```

Set `enabled` on each tool according to the caller’s permissions. A disabled
tool is excluded from discovery and direct execution. Enforce record ownership
and recheck changing access in the service before committing a write.

The agent partitions history by the effective tool names, independent of order.
Start a fresh chat after a permission change. To invalidate history when
the same tools expose different records, include a permission version in
`scope`.
Old records remain subject to your storage retention policy.

When access changes, clear the chat ID and hide the previous transcript.
If the server detects a mismatch first, return the 404, clear that session's
stale ID and let the user start a new chat with their next message. Never
replay a possible write automatically. Recompute the remaining tokens before a new run.

## Pass private context to a read

Use the [scoped table lookup](tools.md#offer-a-tool-only-when-it-is-available).
Only the guest count comes from the model. Bind `context.venue` to the venue
the caller may access. The service stays private, but the times it returns
can reach the model and reviewer.

## Browser client

Use `createAgentClient` with the URL of your handler. For messages that
can interrupt, [show the preview and send a decision](headless-ui.md#connect-one-endpoint).

```ts
import { createAgentClient } from '@agent-inside/core/client';

const chat = createAgentClient({ endpoint: '/chat' });
const reply = await chat.send('A table for four tonight?');
if (reply.finishReason === 'completed') console.log(reply.data.text);
else console.log(reply.interrupt.summary);
console.log(reply.meta.usage.totalTokens);
```

On completion, read `reply.data`. On interruption, show `reply.interrupt` and
keep `reply.meta.threadId` private to that conversation. If you use a custom
screen, pass `replySchema` to validate the completed reply. Malformed replies
raise `AgentClientError` with status 502.

```ts
import { z } from 'zod';

const screen = createAgentClient({
  endpoint: '/screen',
  replySchema: z.object({ message: z.string() }),
});
const result = await screen.send('Stock?');
if (result.finishReason === 'interrupted') {
  console.log(result.interrupt.summary);
} else {
  console.log(result.data.message, result.meta.usage.totalTokens);
}
```

Pass `{ onProgress: setProgress }` to `send` to display the current stage
from a streaming route. The full [event stream](api.md#streaming) stays
on the server.

The client handles JSON, streaming UTF-8 events, cancellation via `signal`
and server error codes on `AgentClientError`. For an encrypted timeline,
let the app save the validated reply after `send` completes. See
[application-owned history](context.md#application-owned-history).
For transports that
already provide authentication, use `createReplyDecoder` with the existing HTTP client.

## Translate assistant errors

For `agent.run()`, check `turn.finishReason` before displaying `turn.text`. On failure the returned conversation stays at its prior
state and usage includes work already performed. The HTTP handler returns
the corresponding error response and skips the session save. A missing
review is `unavailable`. A rejected proposal that exhausts its attempts
is `exhausted`.

Default errors provide a stable `code` and an English `message`. Import
`AgentErrorCode` from `@agent-inside/core` in the client to
translate them. For example, HTTP 429 can mean `BudgetExceeded` (no allowance), or `RateLimited` (request
frequency). The application knows when its allowance resets.

```json
{ "code": "budget_exceeded", "message": "The token budget has been exhausted." }
```

After progress, the SSE `error` event carries a JSON object with an
additional numeric `status`.
Custom response bodies and thrown diagnostics are never copied to the
stream. The default for exhausted attempts is 422 (`Exhausted`), model
unavailability is 503 (`Unavailable`), and cancellation is 499 (`Cancelled`).
These codes cover runtime failures. Authentication and body limits remain
with the host.
