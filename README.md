# Agent Inside

**Turn your app’s existing functions into tools for AI chat and MCP.**

Agent Inside gives **TypeScript** and **Python** apps a shared set of tools
for in-app assistants and MCP servers. Define who can use a tool once.
Let users preview changes and approve exactly what gets saved.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](docs/README.md#typescript) · [Python quickstart](docs/README.md#python)

This branch is a development build. [Build locally](BUILD.md) or [review migration differences](docs/migration.md).

Run a local lookup without an API key or server in [TypeScript](docs/README.md#typescript) or [Python](docs/README.md#python).

> This repository began as [Serverless NestJS](https://github.com/rdlabo-dev/agent-inside/tree/3d41b0a/examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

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

Your service checks permissions and the approved version when it saves.
Use the same action ID to find the booking if the reply gets lost.
[See how the integrations fit together](docs/README.md#approve-and-recover-a-change).

## One lookup, three ways to use it

[Run the example locally without an API key](docs/README.md#compare-chat-and-mcp-offline).
Change one time in the lookup and see it change in your app, chat and MCP.

Wrap your existing `venue` lookup once. Pass the same
`tools` to chat and MCP. These examples assume a public venue and a
configured model. Authenticate requests before serving MCP.

### TypeScript

Use an [AI SDK model](docs/models.md).

```js
import { createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';

const tools = {
  tables: tool({
    enabled: true,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    execute: ({ guests }) => venue.findTables(guests),
  }),
};

const agent = createAgent({ model, tools });
const result = await agent.run('A table for four tonight?');
if (result.finishReason !== 'completed') throw new Error(result.finishReason);
console.log(result.text);
```

Call `await tools.tables({ guests: 4 })` directly from your app.
Pass the same `tools` to the [MCP server](docs/mcp.md).

```js
import { createMcpServer } from '@agent-inside/mcp';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

Use a [connected model](docs/models.md). Direct calls to `tables` run as ordinary Python.

```python
import asyncio
from agent_inside import Agent, tool

@tool(enabled=True)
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

Pass the same `tools` to the [MCP server](docs/mcp.md).

```python
from agent_inside.mcp import create_mcp_server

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
drops during a write, [check the outcome](docs/README.md#approve-and-recover-a-change)
before retrying. MCP clients run their own loop.

## Documentation

[Developer guide](docs/README.md) · [Models and structured output](docs/models.md) · [MCP and authorization](docs/mcp.md) · [Build and test](BUILD.md)
