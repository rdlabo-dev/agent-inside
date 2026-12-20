# Agent Inside

**Turn your app’s existing functions into tools for AI chat and MCP.**

Agent Inside gives **TypeScript** and **Python** apps a shared set of tools
for in-app assistants and MCP servers. Define who can use a tool once.
Let users preview changes and approve exactly what gets saved.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](docs/typescript/README.md) · [Python quickstart](docs/python/README.md)

## Why Agent Inside?

**“What would four guests cost?”** and **“Change my booking to four.”** both
give you a valid guest count. Only one asks you to change the booking.

Agent Inside reviews proposed tool calls against the conversation before
running them in chat. Enable a read-only preview on your booking action
and the assistant can quote a price for four while the reservation stays
at two. When the guest requests a change, the same pricing function supplies
the preview they approve. If the price changes before they confirm, Agent
Inside asks them to approve the new quote.

| If you already use… | What Agent Inside adds |
| --- | --- |
| [Vercel AI SDK](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling) for model calls and tool approvals | Keep your AI SDK model. Agent Inside runs the chat loop, checks proposed calls against user intent and ties approval to the exact preview shown. |
| [MCP SDK](https://modelcontextprotocol.io/docs/sdk) to serve tools | Share one tool definition and access rule across in-app chat, MCP discovery and MCP calls. External assistants run their own model loop. |

Your service still checks permissions and the approved version when it saves.
[See how the integrations fit together](docs/architecture.md#sharing-a-booking-action).

## One lookup, three ways to use it

Wrap your existing `venue` lookup, call it directly, then pass the same
`tools` to chat and MCP. These examples assume a public venue and a
configured model. Authenticate requests before serving MCP.

### TypeScript

Use an [AI SDK model](docs/typescript/providers/README.md#ai-sdk).

```js
import { ToolKind, tool } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { bindTools } from '@agent-inside/core/tools';
import { z } from 'zod';

const tools = bindTools({
  tables: tool({
    kind: ToolKind.Read,
    enabled: true,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => venue.findTables(guests),
  }),
});

console.log(await tools.tables({ guests: 4 }));
const agent = createAgent({ model, tools });
const result = await agent.run('A table for four tonight?');
if (result.finishReason !== 'completed') throw new Error(result.finishReason);
console.log(result.text);
```

Pass the same `tools` to the [MCP server](docs/typescript/mcp.md).

```js
import { createMcpServer } from '@agent-inside/mcp';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

Use a [connected model](docs/python/providers/README.md). Direct calls to `tables` run as ordinary Python.

```python
import asyncio
from agent_inside import Agent, ToolKind, tool

@tool(kind=ToolKind.READ, enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return venue.find_tables(guests)

tools = [tables]
print(tables(4))
agent = Agent(model, tools=tools)
result = asyncio.run(agent.run("A table for four tonight?"))
if result.finish_reason != "completed":
    raise RuntimeError(result.finish_reason)
print(result.text)
```

Pass the same `tools` to the [MCP server](docs/python/mcp.md).

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
)
```

## Documentation

- [Developer guide](docs/README.md) · Set up tools, permissions, HTTP and recovery.
- [Preview a change in TypeScript](docs/typescript/tools.md#ask-what-would-change) or [Python](docs/python/tools.md#preview-a-change) · Reuse your pricing logic for quotes and approvals.
- [Run the booking demo](docs/README.md#run-the-booking-demo-offline) · Verify that retrying an approval saves one change.
- [How a turn works](docs/architecture.md#the-turn-loop) · See when review adds a model call.

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.
