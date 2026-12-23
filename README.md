# Agent Inside

**An AI agent that lives inside your app.**

Users can operate the app they already know in their own words. They can
see what will change and decide whether to proceed.

Agent Inside is an AI agent library for TypeScript and Python. Define
your existing functions as tools once, and share their business logic
and permissions across in-app chat and MCP servers.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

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

Your app defines the business logic. Agent Inside handles the agent.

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

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) without an API key. In **Restaurant**, select **5 guests** to see how availability changes. Switch to **MCP** to inspect the same tool’s inputs and outputs.

### TypeScript

```js
import { tool } from '@agent-inside/core';
import { z } from 'zod';

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().min(1) }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => venue.findTables(guests),
});

export const tools = { tables };
```

**Call it directly**

```js
await tools.tables({ guests: 4 });
```

**Let your agent call it**

```js
import { createAgent } from '@agent-inside/core';

const agent = createAgent({ model, tools });
await agent.run('A table for four tonight?');
```

**Expose it over MCP**

```js
import { createMcpServer } from '@agent-inside/mcp';

export const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

[TypeScript quickstart](docs/typescript/README.md)

### Python

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return venue.find_tables(guests)

tools = [tables]
```

**Call it directly**

```python
tables(4)
```

**Let your agent call it**

```python
from agent_inside import Agent

agent = Agent(model, tools=tools)
await agent.run("A table for four tonight?")
```

**Expose it over MCP**

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
)
```

[Python quickstart](docs/python/README.md)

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
