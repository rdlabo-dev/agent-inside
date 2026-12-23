# Agent Inside

**An AI agent that lives inside your app.**

Users can operate the app they already know in their own words. They can
see what will change and decide whether to proceed.

Agent Inside is an AI agent library for TypeScript and Python. Define
your existing functions as tools once, and share their business logic
and permissions across in-app chat and MCP servers.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

Consider a restaurant booking app.

“How much would it cost for four?”\
“Change my booking to four.”

Both requests can produce `{ guests: 4 }`. Register a read for quotes and
an action for changes. Both use the same pricing function. In chat, Agent Inside
checks the proposed tool call against the conversation. By default, the
action waits for approval before changing the booking.

When the guest approves $200, Agent Inside asks the app to preview the
change again. If the app now quotes $220, Agent Inside leaves the booking
unchanged and requires [fresh approval](docs/guides/approval.md).
[Try the booking change](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)
without an API key. Select **Approve** to simulate the price change.
Only **Approve $220** updates the demo booking.

## Define once. Use it three ways.

Start with a table lookup. Run either example without a model, API key or storage.
Both print `19:00, 20:00`. Change the guest count to six and only `20:00` remains.

### TypeScript

Here `findTables` stands in for your app’s existing lookup. Run `npm install @agent-inside/core zod`. Save as `lookup.mjs` and run `node lookup.mjs` with Node.js 24.

<!-- quickstart js -->

```js
import { tool } from '@agent-inside/core'
import { z } from 'zod'

/** @param {number} guests */
function findTables(guests) {
  return guests <= 4 ? ['19:00', '20:00'] : ['20:00']
}

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => findTables(guests),
})

const times = await tables({ guests: 4 })
console.log(times.join(', '))
```

### Python

Run `python -m pip install agent-inside` with [Python 3.12+](docs/python/README.md).
Save as `lookup.py` and run `python lookup.py`.

<!-- quickstart python -->

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(", ".join(tables(4)))
```

### Reuse the same tool

| Where | TypeScript | Python |
| --- | --- | --- |
| Your app | [Call `tables({ guests: 4 })`](docs/typescript/README.md) | [Call `tables(4)`](docs/python/README.md) |
| Chat | [Pass `tools: { tables }` to `createAgent`](docs/typescript/agent.md) | [Pass `tools=[tables]` to `Agent`](docs/python/agent.md) |
| MCP server | [Register with `createMcpServer`](docs/typescript/mcp.md) | [Register with `create_mcp_server`](docs/python/mcp.md) |

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) without an API key. In **Restaurant**, select **5 guests**, then switch to **MCP** to inspect the same tool’s inputs and outputs.

For changes, [define an action](docs/guides/approval.md). Your app provides the signed-in user's permissions, the current price and the final write. Agent Inside saves the offer and rechecks it on approval.

## Why Agent Inside?

| | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP TypeScript SDK 2.5](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.5.0) | [Mastra](https://mastra.ai/docs/agents/human-in-the-loop) | **Agent Inside** |
| --- | :---: | :---: | :---: | :---: |
| Agent loop | ✅ | — | ✅ | ✅ |
| Live text streaming | ✅ | — | ✅ | — |
| MCP support | Client | Client & server | Client & server | Server |
| Tool authorization across chat and MCP | — | — | [FGA](https://mastra.ai/docs/auth/fga) (EE) | ✅ |
| Model review of intent before chat tool calls | — | — | — | ✅ |
| Built-in tool approval | [Chat](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#tool-execution-approval) | — | Chat | Form, Chat, MCP |
| Reapproval on preview changes | — | — | — | ✅ |
| License | [Apache 2.0](https://github.com/vercel/ai/blob/main/LICENSE) | [Apache 2.0 / MIT](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/LICENSE) | [Apache 2.0 + EE](https://mastra.ai/docs/license#distributing-mastra-in-your-product) | [MIT](LICENSE) |

> **Note:** Some MCP SDK contributions remain under MIT. Mastra’s fine-grained
> authorization (FGA) requires an Enterprise Edition (EE) license in production.

<a id="how-the-harness-runs-a-turn"></a>

## How a turn works

In chat, the model proposes one step at a time. The [shared Rust runtime](runtime/BOUNDARIES.md)
decides when to review, retry or pause for approval, while your SDK checks permissions and runs your tools.
MCP clients run their own loop.

```mermaid
flowchart TD
    Start[User request and authorized tools] --> Model[Generate next step]
    Model -->|Reply| Reply[Validate and reply]
    Model -->|Tool call| Review[Validate arguments and review]
    Review -->|Rejected| Model
    Review -->|Read| Read[Run tool and add evidence] --> Model
    Review -->|Change| Offer[Show a new preview for approval]
    Offer -->|Approved| Check{Terms unchanged?}
    Check -->|No| Offer
    Check -->|Yes| Commit[Commit and save receipt]
```

See how the [harness reviews a turn](docs/concepts/agent-loop.md), how to
[collect approval](docs/guides/approval.md) and how to
[recover a lost reply](docs/guides/recovery.md).

## Documentation

- [Developer guide](docs/README.md)
- [Models and structured output](docs/README.md#models-and-structured-output)
- [MCP and authorization](docs/README.md#mcp-and-authorization)
- [Release notes](https://github.com/rdlabo-dev/agent-inside/releases)
- [Build and test](CONTRIBUTING.md#build-and-check)
