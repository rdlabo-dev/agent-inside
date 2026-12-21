# Conversations

“For six?” makes sense after [the first availability check](README.md#ask-about-a-table).
Keep those turns together even if they arrive in separate HTTP requests.

## Continue a thread

On an unversioned agent, use `agent.run(message)` for one question without saving history. For
follow-ups, create a thread before the first question and reuse it.

`agent.thread()` allocates an ID and a handle without writing to storage.
Use that handle for the first turn. Its ID alone cannot reopen an unsaved conversation.
With a versioned store, `agent.run` also starts a thread automatically. Keep the
handle before running if you need the ID even when the first response is lost.

```js
const thread = agent.thread();
const first = await thread.run('A table for four tonight?');
if (first.finishReason === 'completed') {
  const next = await agent.run('For six?', { threadId: thread.id });
  if (next.finishReason === 'completed') console.log(next.text);
}
```

Expect 7 or 8 pm for four and only 8 pm for six. Use
[explicit history](context.md) if your app already stores the transcript.

## Persist a conversation

For separate requests, save `thread.id` in the authenticated session after a successful turn.
Omit `id` for a new conversation and supply it to continue.

```ts
const saved = createAgent({ model, tools, storage: { conversations } });
const thread = saved.thread({ id: session.threadId });
const turn = await thread.run(question, { context });
if (turn.finishReason === 'completed') session.threadId = thread.id;
```

Authorize the thread ID on the server before opening it. Keep it in the
authenticated user's session. A venue switch can preserve the chat if the
user still has access to its full history and the tool set stays the same.
Use fresh context for new requests and the original target for pending actions.
An unknown ID returns `thread_not_found` before inference.
See the [HTTP example](http.md#share-one-agent) for session locking.

### Choose a store

By default the agent keeps the 100 most recently saved chats in memory.
To change the capacity, import `memoryThreadStore` from the root package
and set `storage: { conversations: memoryThreadStore(500) }`. This limits
chat count. A restart clears local history.
An evicted ID returns `thread_not_found` before inference.

For persistence use a `ThreadStore` with `load(key)` and
`save(key, snapshot)`. Treat the key as opaque and persist the opaque string,
including pending approvals. Runs sharing a store object and key serialize in
one isolate. Across workers, implement `ThreadStore.withLock` on every
instance sharing the same backing store. For example, a store backed by
a service with a keyed exclusive lock can delegate to it.

```ts
import type { ThreadStore } from '@agent-inside/core';

const conversations: ThreadStore = {
  load: (key) => db.load(key),
  save: (key, snapshot) => db.save(key, snapshot),
  withLock: (key, work) => locks.exclusive(key, work),
};
const saved = createAgent({ model, tools, storage: { conversations } });
const thread = saved.thread();
```

Use a shared lock for writes or multiple workers.
[Test a restart](store-recipes.md#test-a-restart) locally, then
[verify locking across workers](store-recipes.md#shared-storage).
Persist [usage](usage.md) separately.

## Continue after a proposed change

For [an action](confirmation.md), save the thread ID when the first turn is
`interrupted` as well as when it completes. Reopen the same authorized thread
with fresh access checks. A decision applies only to the preview the person saw.
For a browser, use [one authenticated endpoint](http.md#share-one-agent).

## Conversation results

`run` resolves to a `RunResult`. Both the agent and thread also expose
`runStreamed` for progress events. The final event and the result promise
share the same turn. These events describe execution, not token deltas.

```js
const { events, result } = thread.runStreamed('Check again');
for await (const event of events) console.log(event.type);
const turn = await result;
if (turn.finishReason === 'completed') console.log(turn.text);
else console.error(turn.errorCode, turn.text);
```

`text` is the answer or an English error message. Only a completed turn advances history.
Check `finishReason` before displaying the answer.
Invalid configuration can throw. Inspect `usage.totalTokens`, `usage.cost`
and `usage.calls` for this run and
`trace` for model choices, reviews and tool calls. Use `toResponse()`
for client JSON. See [structured replies](screen.md#structured-replies-in-the-restaurant-app)
for typed terminal tools and screen streaming.
