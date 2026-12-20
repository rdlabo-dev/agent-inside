# Conversations

“For six?” makes sense after [the first availability check](README.md#ask-about-a-table).
Keep those turns together even if they arrive in separate HTTP requests.

## Continue a thread

Use `agent.run(message)` for one question without saving history. For
follow-ups, create a thread before the first question and reuse it.

```js
const thread = agent.thread();
const first = await thread.run('A table for four tonight?');
if (first.finishReason === 'completed') {
  const next = await thread.run('For six?');
  if (next.finishReason === 'completed') console.log(next.text);
}
```

Expect 7 or 8 pm for four and only 8 pm for six. For separate requests,
save `thread.id` in the authenticated session after a successful turn.
Omit `id` for a new conversation and supply it to continue.

```ts
const saved = agent.threads({ conversations });
const scope = [session.tenantId, session.userId, session.venueId, session.membershipRevision] as const;
const thread = saved.thread({ id: session.threadId, scope });
const turn = await thread.run(question, { context });
if (turn.finishReason === 'completed') session.threadId = thread.id;
```

A configured store requires a trusted scope. Keep handles private and bind
current services, `limits.tokenBudget` and cancellation on each call. An unknown ID or
mismatched scope returns `thread_not_found` before inference.
See the [HTTP example](http.md#share-one-agent) for session locking.

## Persist a conversation

By default the agent keeps the 100 most recently saved chats in memory.
To change the capacity, import `memoryThreadStore` from the root package
and call `agent.threads({ conversations: memoryThreadStore(500) })`. This limits
chat count. A restart clears local history.
An evicted ID returns `thread_not_found` before inference.

For persistence use a `ThreadStore` with `load(key)` and
`save(key, snapshot)`. Treat the key as opaque and persist the opaque string,
including checkpoints. Runs sharing a store object and key serialize in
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
const saved = agent.threads({ conversations });
const thread = saved.thread({ scope: [tenantId, userId] });
```

For a custom `ThreadStore`, run the [store contract tests](../../test/thread-store.ts)
against your adapter. Check owner isolation, round trips and lock release
after failure. Require locking for writes and recovery.

Use an isolated test store. These checks write synthetic records and exercise
one store instance. Test coordination across workers separately. See
[Store recipes](store-recipes.md) for a runnable SQLite example and PostgreSQL,
Cloudflare D1 and Redis persistence options.

The optional lock covers loading, inference, tool calls and saving. Use the
entire opaque key. Hold exclusivity until the callback settles, return its
result and release even on failure. Renew leases through long turns.
Never let a database retry the callback after a conflict. It may already
have written to another service. Without a shared lock, distinct workers
can overwrite each other's updates. Enforce retention in the store.

To test a restart, save this as `resume.mjs` in the repository root.
Run `npm ci`, then `node resume.mjs`.
It creates a private temporary directory and removes it after the demo.

```js
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { fileThreads } from './examples/typescript/file-threads.mjs';
import { tools } from './examples/typescript/support/inventory.mjs';
import { localProvider as provider } from './examples/typescript/support/local-provider.mjs';

const dir = await mkdtemp(join(tmpdir(), 'stock-'));
async function connect() {
  return createAgent({ model: provider.models, decide: provider.decide, tools }).threads({ conversations: await fileThreads(dir) });
}
try {
  const scope = ['local'];
  const thread = (await connect()).thread({ scope });
  const first = await thread.run('red');
  if (first.finishReason !== 'completed') throw new Error(first.finishReason);
  const restarted = await connect();
  const next = await restarted.thread({ id: thread.id, scope }).run('blue');
  console.log(next.finishReason, next.threadId === first.threadId);
} finally {
  await rm(dir, { recursive: true, force: true });
}
```

Expect `completed true`. The [Node file store](../../examples/typescript/file-threads.mjs)
uses atomic file replacement with one writer and a versioned snapshot string.
It stores plaintext. For production, control retention, protect stored data
and coordinate writers across processes. Persist [usage](usage.md) separately.

## Continue after a proposed change

For [an action](confirmation.md), save the thread ID when the first turn is
`interrupted` as well as when it completes. Reopen the same scoped thread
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
