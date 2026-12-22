# Agent Inside

**Turn your app’s existing functions into tools for AI chat and MCP.**

Agent Inside gives **TypeScript** and **Python** apps a shared set of tools
for in-app assistants and MCP servers. Define who can use a tool once.
Let users preview changes and approve exactly what gets saved.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](docs/typescript/README.md) · [Python quickstart](docs/python/README.md)

Upgrading from 0.2? [Resolve pending changes before switching storage](docs/concepts/recovery.md#switch-traffic-safely).

[Try one lookup in your app, chat and MCP](docs/README.md#compare-chat-and-mcp-offline) without a model key or server.

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Why Agent Inside?

| TypeScript feature | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP SDK 2.5](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.5.0) | **Agent Inside** |
| --- | :---: | :---: | :---: |
| Agent loop | ✅ | — | ✅ |
| MCP server | — | ✅ | ✅ |
| Human approval in chat | ✅ | — | ✅ |
| Model review before local tool calls in chat | — | — | ✅ |
| Shared chat and MCP permissions | — | — | ✅ |
| Read-only tools from action previews | — | — | ✅ |
| Reapproval on preview changes | — | — | ✅ |
| MCP client | ✅ | ✅ | — |
| Live text streaming | ✅ | — | — |

✅ SDK or official package · — App or third-party library

Agent Inside streams progress and then the final reply. MCP
[elicitation](https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation)
can collect user input. Every change requires host-confirmed approval.

**“What would four guests cost?”** and **“Change my booking to four.”** both
give you a valid guest count. Only one asks you to change the booking.

Agent Inside reviews proposed tool calls against the conversation before
running them in chat. Enable a read-only preview on your booking action
and the assistant can quote a price for four while the reservation stays
at two. When the guest requests a change, the same pricing function supplies
the preview they approve. If the price changes before they confirm, Agent
Inside asks them to approve the new quote.

Your service checks access and the approved `revision` when it saves.
Use the action ID to find the booking if the reply gets lost.
[See how the integrations fit together](docs/concepts/approval.md).

## One lookup, three ways to use it

[Run the example locally without an API key](docs/README.md#compare-chat-and-mcp-offline).
Change one time in the lookup and see it change in your app, chat and MCP.

Wrap your existing `venue` lookup once. Call it directly from your app, then
pass the same tools to chat and MCP. Only chat needs a model. These examples
assume a public venue. Authenticate requests before serving MCP.

### TypeScript

Use an [AI SDK model](docs/typescript/models.md) for chat. [Set up MCP](docs/typescript/mcp.md) to serve the same lookup.

```js
import { createAgent, tool } from '@agent-inside/core';
import { createMcpServer } from '@agent-inside/mcp';  // Optional
import { z } from 'zod';

export const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().min(1) }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => venue.findTables(guests),
});
const tools = { tables };

if (import.meta.main) {
  // In your app
  console.log(await tables({ guests: 4 }));

  // In chat
  const agent = createAgent({ model, tools });
  const result = await agent.run('A table for four tonight?');
  if (result.finishReason !== 'completed') throw new Error(result.finishReason);
  console.log(result.text);
}

// Over MCP
export const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

Use a [connected model](docs/python/models.md) for chat. [Set up MCP](docs/python/mcp.md) to serve the same lookup.

```python
import asyncio
from agent_inside import Agent, tool
from agent_inside.mcp import create_mcp_server  # Optional

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return venue.find_tables(guests)

tools = [tables]

if __name__ == "__main__":
    # In your app
    print(tables(4))

    # In chat
    agent = Agent(model, tools=tools)
    result = asyncio.run(agent.run("A table for four tonight?"))
    if result.finish_reason != "completed":
        raise RuntimeError(result.finish_reason)
    print(result.text)

# Over MCP
app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
)
```

## How the harness runs a turn

In chat, the model proposes the next step. The [shared Rust runtime](runtime/BOUNDARIES.md)
decides when to request review, retry or stop. The SDK calls your tools and
records usage. Your app checks access and collects approval for changes.

Here’s how a guest can get a quote or request a change that requires approval.

```mermaid
flowchart TD
    Request[Guest request and history] --> Context[Select authorized tools]
    Context --> Model[Model proposes a step]
    Model -->|Answer| Answer[Validate the reply]
    Answer -->|Valid| Reply[Reply to the guest]
    Model -->|Local tool call| Call[Validate arguments and review intent]
    Answer -->|Invalid| Retry{Another step allowed?}
    Call -->|Rejected| Retry
    Retry -->|Yes| Model
    Retry -->|No| Stop[Stop without saving]
    Call -->|Accepted| Access{Access allowed?}
    Access -->|No| Stop
    Access -->|Read or quote| Read[Add the read result]
    Read --> Retry
    Access -->|Booking change| Preview[Show preview and pause]
    Preview -->|Guest declines| Stop
    Preview -->|Guest confirms| Check[Recheck access, expiry and preview]
    Check -->|Access lost or expired| Stop
    Check -->|Terms changed| Preview
    Check -->|Still valid| Save[App checks revision and saves]
    Save -->|Success| Receipt[Return the action result]
```

Ordinary read replies skip answer review. A model’s verdict cannot approve a
booking. The guest sees the new terms before deciding. The app must check
the approved revision and prevent duplicate writes. If the connection
drops during a write, [check the outcome](docs/concepts/recovery.md)
before retrying. MCP clients run their own loop.

## Documentation

[Developer guide](docs/README.md) · [Models and structured output](docs/README.md#models-and-structured-output) · [MCP and authorization](docs/README.md#mcp-and-authorization) · [Build and test](BUILD.md)
