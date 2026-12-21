# Serve chat over HTTP

Use the [public table lookup](README.md) and a server-side model in an authenticated
POST route. Reuse the agent across requests. Check the request size before dispatch.
See the [shared JSON and SSE contract](../sdk-differences.md#shared-http-contract).

## Connect the model

Keep `first.mjs` for the tools. In your server module, reuse your AI SDK
model or copy the OpenRouter setup from the demo’s `if (import.meta.main)`
block. Keep the demo itself unchanged.

```ts
import { createOpenRouter } from '@openrouter/ai-sdk-provider';

const key = process.env.OPENROUTER_API_KEY;
const id = process.env.OPENROUTER_MODEL;
if (!key || !id) throw new Error('Set OPENROUTER_API_KEY and OPENROUTER_MODEL');
const model = createOpenRouter({ apiKey: key })(id);
```

## Ask once

Add this handler to that module. POST `{"message":"A table for four tonight?"}` as JSON. Expect 7 and 8 pm
in `data.text` and `null` in `meta.threadId`. An unversioned agent saves no history unless you pass a session or an existing conversation ID.

```ts
import { createAgent } from '@agent-inside/core';
import { tools } from './first.mjs';

const agent = createAgent({ model, tools });
export function chat(request: Request) {
  return agent.handle(request);
}
```

## Continue a chat

Replace the handler below your agent definition. Keep one server session entry
per chat. Lock the session while reading and saving its ID. Start with no ID.
Send the first question again, then `{"message":"For six?"}`. Expect only 8 pm and the same thread ID.
Use JSON for both requests.

```ts
export async function chat(request: Request, session: { threadId?: string }) {
  return agent.handle(request, { session });
}
```

Pass a mutable server-side object per authenticated chat. Start with `{}`.
The first reply uses JSON even when SSE is requested. Persist changes to `session.threadId` even on error. An immediate write can
save its claim before the first response fails. Reuse that session to check
the receipt. A 404 clears the ID. For manual ID
management, read `meta.threadId` from the successful JSON response or final SSE `reply` and authorize it before reuse.
For example, `agent.handle(request, { threadId, context })` continues that chat.
Use either `session` or `threadId`. Never take the ID directly from the request body.
Let the user start again. Do not replay the message. For persistence across
restarts, [attach a store and authorize the ID](conversations.md#persist-a-conversation).

## Share one agent

To accept messages and decisions on the same route, switch to the
[versioned booking agent](confirmation.md#register-once-decide-per-request).
Apply approval permissions and CSRF protection to both. Derive the
[access and context](#per-user-tool-permissions) on every request from the
authenticated guest, selected venue, booking and current membership.

Keep the session locked until `agent.handle` returns and you have persisted
any ID changes. This prevents concurrent first requests from starting separate chats.
The first response uses JSON so a failed stream cannot leave a provisional ID.

```ts
type ChatSession = { threadId?: string };
export async function chat(
  request: Request, session: ChatSession,
  context: BookingContext,
) {
  return agent.handle(request, { session, context });
}
```

Send `{"message":"Change my booking to three guests."}`. Show the preview
in `meta.interrupt`. After an explicit click, POST `{"interruptId":"…","approved":true}`
or use `false` to decline. Use the displayed ID. A changed price requires
a fresh click. See the [browser loop](headless-ui.md#connect-one-endpoint).

If approval needs a separate route, use `thread.run(request, { context })` for
messages and call `thread.resume` after the additional checks on the other route.
To inspect usage before returning a response, use the same lower-level methods
and [record usage](usage.md) on every outcome. Pass `limits.tokenBudget` on each run.

## Stream progress

Request `text/event-stream` for later messages. The client must also accept
JSON errors before the stream opens. Once open, expect progress followed by
a final `reply` or `error`. See the [shared response format](../sdk-differences.md#shared-http-contract).

The [route example](../../examples/typescript/server.mjs) releases its session
lock when `handle` returns the response. You can send the next question while
the stream is open. Within one isolate, requests sharing a store object and thread ID
wait in submission order until the previous turn finishes, even if its POST
body is still being read. The client need not finish reading the stream first.
Across workers, share the session lock and implement
[`ThreadStore.withLock`](conversations.md#persist-a-conversation) for saved threads.

Cancelling the stream signals the running turn. If a POST is waiting in the
SDK’s local thread queue, cancellation returns HTTP 499 without reading its
body or letting later turns overtake the running turn. A request still waiting
for your application’s session lock follows your server’s cancellation policy. Set a body read
timeout on your server to bound how long the first request can wait.

For [attachments](client-input.md), verify the actual bytes before model use.
The standard handler rejects extra body fields. For [custom requests](screen.md#custom-requests),
validate application fields separately and keep permissions and limits server-side.

## Per-user tool permissions

Only restore a thread from an authenticated, server-owned session. Check
access to the full history before each turn. For decisions, cancellation
and recovery, verify access to the original venue and booking. Bind the
preview revision to that venue, booking and quoted terms. Never use a
client ID as authorization.

Pass a private object for a snapshot or a function for changing access.
Core calls the function after acquiring the lock, then rechecks availability
before dispatch. Return `null` to deny the turn if access changes while
the request is waiting. The original services stay bound for
the turn.

The [inventory example](../../examples/typescript/server.mjs) checks the
authenticated user’s stock permission again after waiting. This only sees
changes reflected in the supplied user object. If your authentication layer
returns a snapshot, query current membership inside the function as below.

```ts
const { tenantId, userId, venueId, bookingId, membershipRevision } = session;
const context = async () => {
  const member = await membership(tenantId, userId, venueId);
  if (!member || member.revision !== membershipRevision) return null;
  return member.servicesForBooking(bookingId);
};
return agent.handle(request, { session, context });
```

Set `enabled` on each tool according to the caller’s permissions. A disabled
tool is excluded from discovery and direct execution. Enforce record ownership
and recheck changing access in the service before committing a write.

The same guest may keep a conversation across venues when the effective
tool names stay the same and all saved history remains authorized. Refresh
the context for each new request. If access to earlier messages is lost,
clear the chat ID and hide the unauthorized history.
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

For example, set `replySchema: z.object({ message: z.string() })` for a
message card. Read `reply.data.message` only after completion.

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
the corresponding error response. Persist session changes even on failure so you can reconcile a claimed write. A missing
review is `unavailable`. A rejected proposal that exhausts its attempts
is `exhausted`.

Default errors provide a stable `code` and an English `message`. Import
`AgentErrorCode` from `@agent-inside/core/server` in the client to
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
