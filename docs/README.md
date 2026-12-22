# One lookup in your app, chat and MCP

Start with a local price calculation. Neither example needs a model key, a server or a source checkout.

## Wrap your own function

### TypeScript

With Node.js 24, install the core package and Zod for this example. Save the code as `lookup.mjs` and run `node lookup.mjs`.

```sh
npm install @agent-inside/core@0.3.0 zod@^4.5.4
```

```js
import { tool } from '@agent-inside/core'
import { z } from 'zod'

const price = guests => guests * 5000
const total = tool({
  description: 'Dinner price in yen',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.int(),
  execute: ({ guests }) => price(guests),
})
console.log(await total({ guests: 4 }))
```

### Python

Wheels support standard CPython 3.12+ on Linux with glibc 2.17+ (x86-64 and arm64), macOS arm64 and Windows x86-64. Use a virtual environment. Save the code as `lookup.py` and run `python lookup.py`.

```sh
python -m pip install agent-inside==0.3.0
```

```python
from agent_inside import tool

@tool()
def total(guests: int) -> int:
    """Dinner price in yen"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return guests * 5000

print(total(4))
```

Both print **20000**. Call the tool like any function. For a private read, derive the permission from authenticated host context on every call. The [TypeScript](../test/tools.ts) and [Python](../test/tools.py) examples also remove a private note through the public result type.

## Compare chat and MCP offline

In a source checkout, [build the SDKs](../BUILD.md#build-and-check) and run either command. For a browser demo, [open the Playground](../playground/README.md).

| Language | Command | Change the lookup here |
| --- | --- | --- |
| TypeScript | `node test/lookup.mjs` | [tools.ts](../test/tools.ts) |
| Python | `.venv/bin/python test/lookup.py` | [tools.py](../test/tools.py) |

For four guests, all three paths return **19:00 and 20:00, ¥20,000**. Change the price per guest in the linked function and rerun. The app, the chat answer and the MCP client all pick up the change. The private note stays inside the service.

Only the model is scripted. [TypeScript](../test/lookup.mjs) and [Python](../test/lookup.py) call the tool directly, run the agent and connect a local MCP client. MCP requires an explicit `enabled` policy. Use `true` (Python `True`) only for public data.

## Continue a conversation

Choose where the conversation lives. The same choices apply in TypeScript and Python.

| Use case | How to continue |
| --- | --- |
| One lookup | Call `agent.run(question)`. No store required. |
| Your app already keeps read-only chat history | Pass authorized question and answer pairs as [`prior`](models.md#supply-app-facts-for-one-turn) to `agent.run()`. Keep identity and business facts in the app. |
| One in-memory conversation | Reuse the same `agent.thread()` object and call `await thread.run(question)`. Its in-memory state ends with the object. |
| Requests can reach different instances | Supply shared storage and pass the returned `threadId` with subsequent HTTP questions. For direct calls, reopen with `agent.thread({ id })` in TypeScript or `agent.thread(id=id)` in Python. |

Assume each request can land on a new instance. Recreate the authorized tools and context there. Scope storage to the authenticated owner and resource before loading a thread. A thread ID alone grants no access. The [NestJS and PostgreSQL example](../examples/typescript/serverless-nestjs/README.md#continue-on-another-instance) needs no instance routing table or sticky session.

A stored thread resumes at a saved boundary. It keeps recent dialogue and pending decisions. It cannot continue a model call midway through generation. For actions, always supply durable storage and a contract version, even when the app keeps its own history.

## Approve and recover a change

Start with the [TypeScript](../test/booking.ts) or [Python](../test/booking.py) booking service. Reuse the quote for estimates and approval. A preview is side-effect free. Bind the store to the signed-in guest and selected booking. Follow the [thread examples](../BUILD.md#from-a-question-to-a-confirmed-change) and [host guarantees](../BUILD.md#what-the-host-guarantees).

The thread ID identifies the conversation. The action ID identifies one proposal. Keep the ID shown with the offer and send it back with the decision. A revised offer has a new ID. After a completed change, use the SDK result’s `actionId` (Python `action_id`) to find the service receipt, even after reopening the thread before the next turn.

The [restart tests](../test/journey.py) stop the app before and after a write, then reopen the same thread. If a receipt is missing, resolve the outcome with the original service before retrying. Never infer a booking from generated text.

## Use your existing server

For a Hono app on Workers, mount the agent inside the authenticated route. For example, with the public lookup above, use `app.post('/chat', c => agent.handle(c.req.raw))`. The `workerd` package condition selects a static Wasm import. If you bundle manually, enable that condition and include the imported `.wasm` as a compiled module.

Send JSON by POST. Request `text/event-stream` for progress events. The handler uses `Accept` weights, defaults to JSON and returns 406 before running the agent if neither format is acceptable.

In Python, mount `agent.handle` as an ASGI handler for HTTP requests. For private tools, pass the signed-in user's context on every request. See the [ASGI example](../test/app_http.py) for JSON and streaming responses.

To persist approvals in Node, see the [SQLite implementation](../test/worker.mjs). Each save commits independently under an exclusive lock. The [restart test](../test/journey.py) shows how to recover a lost response without repeating the write.

## Next steps

- [Draft, edit and approve a change in an existing form](drafts.md)
- [Model connections, files and typed replies](models.md)
- [Protect MCP and approve changes](mcp.md)
- [Page through results and understand conversation limits](../BUILD.md#paging-and-conversation-limits)
- [Serve chat over HTTP](../BUILD.md#app-http-endpoint)
- [Differences from the previous SDK](migration.md)

## Reuse a TypeScript schema

Direct tools accept [Standard Schema V1](https://standardschema.dev/) validators, including async ones. For model tools, structured answers and MCP, use a schema that also implements Standard JSON Schema V1. See the [ArkType example](../test/standard.mjs). The HTTP handler requires Zod 4.5.4 or later in the 4.x series.

Define tool arguments as objects. Zod objects retain strict key checking. With other validators, configure the schema to reject undeclared fields when needed. Model calls use draft-07 for inputs. Tool results and MCP use draft-2020-12. Use transforms with a representable output schema and keep them deterministic so approval can revalidate the original input.
