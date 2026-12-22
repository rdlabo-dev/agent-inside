# Agent Inside

**An AI agent that lives inside your app.**

Users can operate the app they already know in their own words. They can
see what will change and decide whether to proceed.

Agent Inside is an AI agent framework for TypeScript and Python. Define
your existing functions as tools once, and share their business logic
and permissions across in-app chat and MCP servers.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)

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

AI SDK and MCP SDK help you build AI agents and MCP servers. Agent Inside
is designed to bring an AI agent into your existing app.

**“What would four guests cost?”**\
**“Change my booking to four.”**

Both give you `{ guests: 4 }`. Only one asks you to change the booking.

In chat, Agent Inside reviews tool calls against the conversation before
execution. For a quote, the reservation stays at two. For a change, it
shows the price for four and waits for approval. If the price changes
before confirmation, it asks for approval again.

You can focus on what your tools do.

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
    Answer -->|Invalid format| Repair{Answer-only retry available?}
    Repair -->|Yes| Fix[Generate without tools]
    Fix --> Answer
    Repair -->|No| Stop[Stop without a new answer]
    Answer -->|Review rejects claim| Retry{Another step allowed?}
    Call -->|Rejected| Retry
    Retry -->|Yes| Model
    Retry -->|No| Stop
    Call -->|Accepted| Access{Access allowed?}
    Access -->|No| Stop
    Access -->|Read or quote| Read[Add the read result]
    Read --> Retry
    Access -->|Booking change| Preview[Show preview and pause]
    Preview -->|Guest declines| Decline[Save declined receipt]
    Preview -->|Guest confirms| Check[Recheck access, expiry and preview]
    Check -->|Access lost or expired| Stop
    Check -->|Terms changed| Preview
    Check -->|Still valid| Claim[Persist action claim]
    Claim --> Save[App checks access and revision at commit]
    Save -->|Success| Receipt[Save and return the action result]
    Save -->|Outcome uncertain| Recover[Restore and check the service receipt]
```

With actions available, the harness checks replies based on estimates or no
tool evidence for unsupported completion claims. Ordinary read replies skip
that check. A model’s verdict cannot approve a booking. The guest sees the
new terms before deciding. The app must check
the approved revision and prevent duplicate writes. If the connection
drops during a write, [check the outcome](docs/concepts/recovery.md)
before retrying. MCP clients run their own loop.

## Documentation

- [Developer guide](docs/README.md)
- [Models and structured output](docs/README.md#models-and-structured-output)
- [MCP and authorization](docs/README.md#mcp-and-authorization)
- [Build and test](BUILD.md)
