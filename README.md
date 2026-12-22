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

**“What would four guests cost?”**\
**“Change my booking to four.”**

Both can produce `{ guests: 4 }`. Only the second asks you to change the booking.
In chat, Agent Inside reviews the proposed tool call against the conversation.

**Same tool. Same arguments. Different price.**

The guest sees a total of $200 for four. When they approve, Agent Inside
runs the preview again. If the total is now $220, the booking stays unchanged.
Your app must show the new price and ask again. Over MCP, the call stops
with an error. Your app [restores the original thread](docs/guides/approval.md#mcp)
to collect the new approval.

| | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP SDK 2.5](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.5.0) | [Mastra](https://mastra.ai/docs/agents/human-in-the-loop) | **Agent Inside** |
| --- | :---: | :---: | :---: | :---: |
| Agent loop | ✅ | — | ✅ | ✅ |
| Live text streaming | ✅ | — | ✅ | — |
| MCP support | Client | Client & server | Client & server | Server |
| Tool authorization across chat and MCP | — | — | [FGA](https://mastra.ai/docs/auth/fga) (EE) | `enabled` |
| Model review of intent before chat tool calls | — | — | — | ✅ |
| Built-in tool approval | [Chat](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling#tool-execution-approval) | — | Chat | App, Chat, MCP |
| Reapproval on preview changes | — | — | — | ✅ |
| License | [Apache 2.0](https://github.com/vercel/ai/blob/main/LICENSE) | [Apache 2.0 / MIT](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/LICENSE) | [Apache 2.0 + EE](https://mastra.ai/docs/license#distributing-mastra-in-your-product) | [MIT](LICENSE) |

TypeScript SDKs · ✅ Built in or available in an official package · — No built-in equivalent

Tool approval means the SDK pauses execution for a human decision.
**App** uses `agent.run(proposal)` from a form without a model. **Chat** covers
model-proposed calls and **MCP** covers server-side calls. Direct calls to
Agent Inside actions run immediately by default.

Some MCP SDK contributions remain under MIT. Mastra’s fine-grained
authorization (FGA) requires an Enterprise Edition (EE) license in production.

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
    Review -->|Read or estimate| Read[Run tool and add evidence] --> Model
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
