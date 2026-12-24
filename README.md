# Agent Inside

**An AI agent that lives inside your app.**

Users can operate the app they already know in their own words. They can
see what will change and decide whether to proceed.

Agent Inside is an AI agent library for TypeScript and Python. Define
your existing functions as tools once, and share their business logic
and permissions across in-app chat and MCP servers.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Define once. Use it three ways.

The same `tables` function works in your **app**, in **chat** and over **MCP**. Only chat needs a configured `model`. A direct lookup ignores `storage`. Chat uses it to save the conversation. MCP takes your app’s storage factory (`storageFor` or `storage_for`) and only calls it for actions.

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
  execute: ({ guests }) => guests <= 4 ? ['19:00', '20:00'] : ['20:00'],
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

const mcp = createMcpServer({ name: 'restaurant', version: '1', tools: { tables }, storage: storageFor })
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
    "restaurant", version="1", tools=[tables], storage=storage_for, allowed_hosts=["booking.example.com"],
)
```

[Python quickstart](docs/python/README.md)

For changes, [define an action](docs/guides/approval.md). If the terms change before approval, Agent Inside asks again. [Try reapproval in the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval) without an API key.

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
