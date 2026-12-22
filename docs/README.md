# One lookup in your app, chat and MCP

Build the [standalone packages](../BUILD.md) first. These examples work locally with no credentials. The packages at version 0.0.0 are development artifacts. Run Node 24 from the checkout, or use its Python 3.12 virtual environment.

## Compare chat and MCP offline

Run either command from the checkout after setup.

| Language | Command | Change the lookup here |
| --- | --- | --- |
| TypeScript | `node test/lookup.mjs` | [tools.ts](../test/tools.ts) |
| Python | `.venv/bin/python test/lookup.py` | [tools.py](../test/tools.py) |

For four guests, all three paths return **19:00 and 20:00, ¥20,000**. Change the price per guest in the linked function and rerun. The app, the chat answer and the MCP client all pick up the change. The private note stays inside the service.

Only the model is scripted. [TypeScript](../test/lookup.mjs) and [Python](../test/lookup.py) call the tool directly, run the agent and connect a local MCP client. MCP requires an explicit `enabled` policy. Use `true` (Python `True`) only for public data.

## Wrap your own function

### TypeScript

This example uses Zod 4 (4.5.4 or later in the 4.x series). Save as `lookup.mjs` and run `node lookup.mjs`.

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

Save as `lookup.py` and run `.venv/bin/python lookup.py`.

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

## Continue a conversation

Use `agent.run(question)` for a single question. For follow-ups, start with `thread = agent.thread()` and call `await thread.run(question)` for every turn. Add storage to reopen a thread across requests.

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
