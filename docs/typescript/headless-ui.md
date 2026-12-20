# Show an approval card

Use the [browser controller](../../examples/typescript/approval-chat.mjs) with
the [booking action](confirmation.md). It keeps one conversation in memory.
Create a fresh controller when the signed-in user or conversation changes.

```js
import { createApprovalChat } from './approval-chat.mjs';

const chat = createApprovalChat({ endpoint: '/chat' });
const unsubscribe = chat.subscribe(() => render(chat.getSnapshot()));
await chat.send('Change my booking to three guests.');
```

Show `messages` as text and `stage` as progress. Only enable chat input in
`idle`. In `awaiting_approval`, display the summary, every change, warnings
and expiry. Bind each button to the ID of the card the user actually saw.

```js
function showCard({ interrupt }) {
  const { interruptId } = interrupt;
  renderCard(interrupt, {
    approve: () => chat.decide(interruptId, true),
    decline: () => chat.decide(interruptId, false),
  });
}
```

Clear the card while resuming. A changed price produces a new card and
requires another click. In `error`, stop and [check the outcome](confirmation.md#reconcile-an-uncertain-write)
before continuing. Call `unsubscribe()` when the view closes.

## Connect one endpoint

Use the same authenticated fetch wrapper with CSRF protection for messages
and decisions. Pass it as `fetch` to the controller. If you build your own
UI, keep showing each revised preview until the turn completes.

```js
import { createAgentClient } from '@agent-inside/core/client';

const client = createAgentClient({ endpoint: '/chat', fetch });
let reply = await client.send('Change my booking to three guests.');
while (reply.finishReason === 'interrupted') {
  const approved = await showConfirmation(reply.interrupt);
  reply = await client.send({ interruptId: reply.interrupt.interruptId, approved });
}
renderAnswer(reply.data.text);
```

Resolve `showConfirmation` only on an explicit approval or refusal. The
server accepts exactly `{ interruptId, approved }` as JSON. When the
agent supports `thread.resume` and the server supplies an existing thread
ID, `agent.handle` routes decisions automatically. Apply the same permission
checks to this endpoint that you require for approvals.

After authentication, derive `scope` and fresh `context` from the session.
Under the [session lock](http.md#share-one-agent), request JSON for the
first turn to save the server-issued ID before releasing the lock. Later
turns can stream.

```js
async function chat(request, session, scope, context) {
  const { threadId } = session;
  if (threadId === undefined) {
    const headers = new Headers(request.headers);
    headers.set('Accept', 'application/json');
    request = new Request(request, { headers });
  }
  const response = await agent.handle(request, { threadId, scope, context });
  if (threadId === undefined && response.ok) session.threadId = response.headers.get('X-Thread-Id');
  return response;
}
```

If approvals require a separate route, use `thread.run(request, { context })`
or `thread.runStreamed(request, { context })` for messages. Only call
[thread.resume](confirmation.md#register-once-decide-per-request) on the approval route
after its additional checks.

## Subscribe in your UI

- React: `useSyncExternalStore(chat.subscribe, chat.getSnapshot)`
- Vue: `const state = shallowRef(chat.getSnapshot()); onScopeDispose(chat.subscribe(() => { state.value = chat.getSnapshot(); }));`
- Angular: `const state = signal(chat.getSnapshot()); destroyRef.onDestroy(chat.subscribe(() => state.set(chat.getSnapshot())));`
