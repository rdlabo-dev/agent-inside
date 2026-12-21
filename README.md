# Agent Inside

**Turn your app’s existing functions into tools for AI chat and MCP.**

Agent Inside gives **TypeScript** and **Python** apps a shared set of tools
for in-app assistants and MCP servers. Define who can use a tool once.
Let users preview changes and approve exactly what gets saved.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](docs/typescript/README.md) · [Python quickstart](docs/python/README.md)

Upgrading from 0.2.0? [Check stored conversations, pending approvals and SDK changes](CHANGELOG.md#030).

## Start with one lookup

Find out when the restaurant opens. Both examples print `5 to 9 pm`
without a model, server or API key.

**TypeScript** · Install `@agent-inside/core` and run this as an ES module.

```javascript
import { tool } from '@agent-inside/core';

const hours = tool({ description: 'Opening hours today', execute: () => '5 to 9 pm' });
const tools = { hours };
console.log(await tools.hours());
```

[Ask an offline agent using the same tools](docs/typescript/README.md#test-the-agent-offline).

**Python** · Start with the function you already call in your app.

```python
def hours() -> str:
    """Opening hours today."""
    return "5 to 9 pm"


print(hours())
```

[Install the SDK and pass the function to an offline agent](docs/python/README.md#try-a-read-without-a-model).

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Why Agent Inside?

| TypeScript feature | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP SDK 2.6](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | **Agent Inside** |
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
can collect user input. The host decides which actions require approval.

**“What would four guests cost?”** and **“Change my booking to four.”** both
give you a valid guest count. Only one asks you to change the booking.

Agent Inside reviews proposed tool calls against the conversation before
running them in chat. Enable a read-only preview on your booking action
and the assistant can quote a price for four while the reservation stays
at two. When the guest requests a change, the same pricing function supplies
the preview they approve. If the price changes before they confirm, Agent
Inside asks them to approve the new quote.

Your service still checks permissions and the approved version when it saves.
[See how the integrations fit together](docs/architecture.md#sharing-a-booking-action).

## One lookup, three ways to use it

[Run the example locally without an API key](docs/README.md#compare-chat-and-mcp-offline).
Change one time in the lookup and see it change in your app, chat and MCP.

Wrap your existing `venue` lookup once. Pass the same
`tools` to chat and MCP. These examples assume a public venue and a
configured model. Authenticate requests before serving MCP.

### TypeScript

Use an [AI SDK model](docs/typescript/providers/README.md#ai-sdk).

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

For [direct calls from your app](docs/typescript/direct-tools.md), use `bindTools(tools)`.
Pass the same `tools` to the [MCP server](docs/typescript/mcp.md).

```js
import { createMcpServer } from '@agent-inside/mcp';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

Use a [connected model](docs/python/providers/README.md). Direct calls to `tables` run as ordinary Python.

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

Pass the same `tools` to the [MCP server](docs/python/mcp.md).

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
)
```

## How the harness runs a turn

In chat, the model proposes the next step. The [shared Rust runtime](runtime/BOUNDARIES.md)
decides when to request review, retry or stop. The SDK calls your tools and
records usage. Your app checks access and decides which changes need approval.

Here’s how a guest can get a quote or request a change that requires approval.

```mermaid
flowchart TD
    Request[Guest request and history] --> Context[Select tools and model]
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

Ordinary replies skip model review. A model’s verdict cannot approve a
booking. The guest sees the new terms before deciding. The app must check
the approved revision and prevent duplicate writes. If the connection
drops during a write, [check the outcome](docs/README.md#approve-and-recover-a-change)
before retrying. MCP clients run their own loop.

## Documentation

| Topic | TypeScript | Python |
| --- | --- | --- |
| Getting started | [Install and run](docs/typescript/README.md) | [Install and run](docs/python/README.md) |
| Tools | [Define tools](docs/typescript/tools.md) | [Define tools](docs/python/tools.md) |
| Model providers | [Choose a connection](docs/typescript/providers/README.md) | [Choose a connection](docs/python/providers/README.md) |
| MCP server | [Share tools](docs/typescript/mcp.md) | [Share tools](docs/python/mcp.md) |
| Conversations | [Continue a conversation](docs/typescript/conversations.md) | [Continue a conversation](docs/python/conversations.md) |
| Usage and cost | [Limit token use](docs/typescript/usage.md) | [Limit token use](docs/python/usage.md) |
| Approval and recovery | [Pause and resume an action](docs/typescript/confirmation.md) | [Pause and resume an action](docs/python/confirmation.md) |
| Examples | [Browse examples](docs/typescript/examples.md) | [Browse examples](docs/python/examples.md) |
| API reference | [Agent API](docs/typescript/api.md) | [Agent API](docs/python/api.md) |

- [Developer guide](docs/README.md) · Set up tools, permissions, HTTP and recovery.
- [Preview a change in TypeScript](docs/typescript/tools.md#ask-what-would-change) or [Python](docs/python/tools.md#preview-a-change) · Reuse your pricing logic for quotes and approvals.
- [Run the booking demo](docs/README.md#run-the-booking-demo-offline) · Verify that retrying an approval saves one change.
- [How a turn works](docs/architecture.md#the-turn-loop) · See when review adds a model call.
