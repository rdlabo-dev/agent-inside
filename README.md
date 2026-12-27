<h1 align="center">
  <img src="assets/agent-inside.svg" alt="Agent Inside" width="440">
</h1>

<p align="center"><strong>Your app already has what an AI agent needs.</strong></p>

<p align="center">
  <a href="https://docs.rdlabo.dev/projects/agent-inside/playground/">Playground</a> ·
  <a href="#typescript">TypeScript</a> ·
  <a href="#python">Python</a>
</p>

Agent Inside turns your existing functions into tools for AI agents.
Add AI chat and an MCP server to your app, using the same business logic
and permissions you already have.

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Define once. Use it three ways.

The same `tables` function works in your **app**, in **chat** and over **MCP**. Only chat needs a configured `model`.

Create a store for the current user and pass `storage` from the first call. A direct lookup leaves the store untouched. Chat saves the conversation there. These examples keep it in memory while the app is running.

### TypeScript

**1. Call `tables` directly in your app**

<!-- quickstart js -->

```js
import { memoryStorage, tool } from '@agent-inside/core'
import { z } from 'zod'

const storage = memoryStorage()

const tables = tool({
  description: 'Find tables tonight',
  enabled: true,
  inputSchema: z.object({ guests: z.int().positive() }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => guests > 6 ? [] : guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
})

const times = await tables({ guests: 4 }, { storage })
console.log(times.join(', ')) // 19:00, 20:00
```

**2. Let your chat agent call `tables`**

```js
import { createAgent } from '@agent-inside/core'

const agent = createAgent({ model, tools: { tables } })
const reply = await agent.run('A table for four tonight?', { storage })
```

**3. Expose `tables` through your MCP server**

```js
import { createMcpServer } from '@agent-inside/mcp'

const mcp = createMcpServer({ name: 'restaurant', version: '1', tools: { tables } })
```

[TypeScript quickstart](docs/typescript/README.md)

### Python

**1. Call `tables` directly in your app**

<!-- quickstart python -->

```python
from agent_inside import memory_storage, tool

storage = memory_storage()

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    if guests > 6:
        return []
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(", ".join(tables(4, storage=storage)))  # 19:00, 20:00
```

**2. Let your chat agent call `tables`**

```python
from agent_inside import Agent

# Inside your app's async request handler
agent = Agent(model, tools=[tables])
reply = await agent.run("A table for four tonight?", storage=storage)
```

**3. Expose `tables` through your MCP server**

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1", tools=[tables], allowed_hosts=["booking.example.com"],
)
```

[Python quickstart](docs/python/README.md)

For changes, [define an action](docs/typescript/approval.md). If the terms change before approval, Agent Inside asks again. [Try reapproval in the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) without an API key.

## Why Agent Inside?

| | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP TypeScript SDK 2.5](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.5.0) | [Mastra](https://mastra.ai/docs/agents/human-in-the-loop) | **Agent Inside** |
| --- | :---: | :---: | :---: | :---: |
| Agent loop | ✅ | — | ✅ | ✅ |
| Live text streaming | ✅ | — | ✅ | ✅ |
| MCP support | Client | Client & server | Client & server | Server |
| Tool authorization across chat and MCP | — | — | [FGA](https://mastra.ai/docs/auth/fga) (EE) | ✅ |
| Built-in tool approval | [Chat](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#tool-execution-approval) | — | Chat | Form, Chat, MCP |
| Reapproval on preview changes | — | — | — | ✅ |
| License | [Apache 2.0](https://github.com/vercel/ai/blob/main/LICENSE) | [Apache 2.0 / MIT](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/LICENSE) | [Apache 2.0 + EE](https://mastra.ai/docs/license#distributing-mastra-in-your-product) | [MIT](LICENSE) |

> **Note:** Some MCP SDK contributions remain under MIT. Mastra’s fine-grained
> authorization (FGA) requires an Enterprise Edition (EE) license in production.

## How a turn works

In chat, the model proposes one step at a time. The [shared Rust runtime](runtime/BOUNDARIES.md)
selects a model when routing is configured and decides when to retry or pause for approval, while your SDK checks permissions and runs your tools.
MCP clients run their own loop.

```mermaid
flowchart TD
    Start[User request and authorized tools] --> Model[Generate next step]
    Model -->|Reply| Reply[Validate and reply]
    Model -->|Tool call| Validate[Check access and validate inputs]
    Validate -->|Invalid input| Model
    Validate -->|Read| Read[Run tool and add evidence] --> Model
    Validate -->|Change| Offer[Show a new preview for approval]
    Offer -->|Approved| Check{Terms unchanged?}
    Check -->|No| Offer
    Check -->|Yes| Commit[Commit and save receipt]
```

See how the [harness handles a turn](docs/concepts/agent-loop.md), how to
[collect approval](docs/typescript/approval.md) and how to
[recover a lost reply](docs/reference/errors.md#when-the-outcome-is-unknown).

## Documentation

- [Developer guide](docs/README.md)
- [Models and structured output](docs/README.md#guides)
- [MCP and authorization](docs/README.md#mcp)
- [Release notes](https://github.com/rdlabo-dev/agent-inside/releases)
- [Build and test](CONTRIBUTING.md#build-and-check)
