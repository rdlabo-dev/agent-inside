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

With ESM code splitting, the browser loads the approval validator on
the first approval request. Deploy the generated chunks with your app.
If validation or loading fails, the client rejects the reply. Keep the
approval buttons hidden until you receive a validated interrupt.

Use the same authenticated fetch wrapper with CSRF protection for messages
and decisions. Pass it as `fetch` to the controller. If you build your own
UI, keep showing each revised preview until the turn completes.

```ts
import { createAgentClient } from '@agent-inside/core/client';

const client = createAgentClient({ endpoint: '/chat', fetch });
let reply = await client.send('Change my booking to three guests.');
while (reply.finishReason === 'interrupted') {
  const approved = await showConfirmation(reply.interrupt);
  reply = await client.send({ interruptId: reply.interrupt.interruptId, approved });
}
renderAnswer(reply.data.text);
```

Resolve `showConfirmation` only after an explicit click. Post decisions
to the [same authenticated handler](http.md#share-one-agent) with the same
credentials and CSRF protection as messages.

## Subscribe in your UI

- React: `useSyncExternalStore(chat.subscribe, chat.getSnapshot)`
- Vue: `const state = shallowRef(chat.getSnapshot()); onScopeDispose(chat.subscribe(() => { state.value = chat.getSnapshot(); }));`
- Angular: `const state = signal(chat.getSnapshot()); destroyRef.onDestroy(chat.subscribe(() => state.set(chat.getSnapshot())));`
