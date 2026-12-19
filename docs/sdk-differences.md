# SDK differences

Choose the language of your app. The examples follow the same guest from
a table lookup to a confirmed booking change. Use the
[TypeScript API](typescript/api.md) or [Python API](python/api.md) for call signatures.

| Task | TypeScript | Python |
| --- | --- | --- |
| Register a tool | [Standard Schema](typescript/tools.md) | [Function annotations](python/tools.md) |
| Choose a provider | [Connections](typescript/providers/README.md) | [Connections](python/providers/README.md) |
| Use OpenRouter | [Direct or AI SDK](typescript/providers/openrouter.md) | [Direct](python/providers/openrouter.md) |
| Configure a turn | [Run options](typescript/invocation.md) | [Run options](python/invocation.md) |
| Set an allowance | [Usage and cost](typescript/usage.md) | [Usage and cost](python/usage.md) |
| Continue by ID | [Conversations](typescript/conversations.md) | [Conversations](python/conversations.md) |
| Supply history | [Context](typescript/context.md) | [Context](python/context.md) |
| Persist conversations | [Store recipes](typescript/store-recipes.md) | [Store recipes](python/store-recipes.md) |
| Review a change | [Approval](typescript/confirmation.md) | [Approval](python/confirmation.md) |
| Recover after a disconnect | [Checkpoints](typescript/execution.md) | [Checkpoints](python/execution.md) |
| Request a typed answer | [Output schema](typescript/structured.md) | [Return type](python/structured.md) |
| Serve JSON or SSE | [Fetch](typescript/http.md) | [Starlette](python/http.md) |
| Populate a form | [Screen](typescript/screen.md) | [Screen](python/screen.md) |
| Share tools | [MCP](typescript/mcp.md) | [MCP](python/mcp.md) |
| Connect an application | [Restaurant](typescript/restaurant.md) | [Restaurant](python/restaurant.md) |

## Choose how to run

| Goal | TypeScript | Python |
| --- | --- | --- |
| Ask once without saving history | `agent.run(message)` | `agent.run(message)` |
| Start a conversation | `agent.thread()` | `agent.thread()` |
| Reopen a conversation | `agent.thread({ id, scope })` | `agent.thread(id=key, scope=scope)` |
| Ask a follow-up | `thread.run(message)` | `thread.run(message)` |
| Limit attempts | `{ limits: { maxSteps: 3 } }` | `limits={"max_steps": 3}` |
| Start a chat over HTTP | `agent.handle(request)` | `agent.handle(request)` |
| Continue over HTTP | `agent.handle(request, { threadId: id })` | `agent.handle(request, thread_id=key)` |
| Skip HTTP history | `agent.handle(request, { threadId: null })` | `agent.handle(request, thread_id=None)` |

Await the run and HTTP calls. With a versioned store, use a thread for
every turn. Both SDKs retain up to 100 local conversations per agent. On a server, bind
the authenticated owner when starting and resuming a thread. Each SDK
uses its own storage format. Keep outstanding operations with their
original binding and store.

For a one-off run with storage attached, TypeScript requires a trusted
`scope` to select the default budget account. In Python pass the account
itself as `budget`. Both SDKs require a trusted owner scope for stored threads.

TypeScript returns a stream with events and a result promise. Python yields
the final result in the last event of an async iterator. TypeScript attaches
a store with `load`, `save` and optional locking. Python opens a locked row
with an async context manager. For actions, the Python host provides a journal
and checks authorization at claim time. Checkpointed Python reads can repeat
inference and reads after a restart. Both services must verify a write
against the approved revision and handle duplicate delivery.

## Platform-specific guides

The TypeScript SDK also covers [browser media](typescript/client-input.md),
[a headless UI](typescript/headless-ui.md), [Workers bindings](typescript/providers/cloudflare.md),
[Vercel AI Gateway](typescript/providers/vercel.md) and [npm migration](typescript/tool-migration.md).
