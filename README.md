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

In chat, the model proposes one step at a time. The [shared Rust runtime](runtime/BOUNDARIES.md)
decides when to review, retry or stop. The SDK checks access and runs your
tools. MCP clients run their own loop.

### Answer or propose a change

```mermaid
flowchart TD
    Start[Guest request and authorized tools] --> Model[Generate the next step]
    Model -->|Reply| Answer[Validate the reply and review when needed]
    Answer -->|Accepted| Reply[Reply to the guest]
    Answer -->|False completion claim| Retry{Steps left?}
    Model -->|Tool call| Call[Validate arguments and review the call]
    Call -->|Rejected| Retry
    Call -->|Accepted| Access{Still authorized?}
    Access -->|No| Stop[Stop]
    Access -->|Read or quote| Read[Add the result as evidence]
    Read --> Retry
    Retry -->|Yes| Model
    Retry -->|No| Stop
    Access -->|Change| Offer[Save the preview and pause for approval]
```

For ordinary reads with no supplied arguments, the reviewer checks only
the source and scope. For other calls, including estimates and changes,
it also checks intent and the evidence for any supplied values.

When actions are available, the harness checks whether a reply falsely
claims a change was made. It runs this review only if the turn includes
an estimate or has no tool results.

On the last step, the model can reply or propose a change, but cannot
request another lookup. If a structured reply fails validation and a step
remains, the harness retries once without tools. If the revised reply
fails validation or review, the turn stops.

### Approve a change

Your app submits the guest’s decision with the action ID of the current,
unexpired preview. No model runs during confirmation.

```mermaid
flowchart TD
    Offer[Show the saved preview] --> Decision{Guest decision}
    Decision -->|Decline| Decline[Record the refusal]
    Decision -->|Approve| Check[Recheck access and expiry, then compare previews]
    Check -->|Access lost or expired| Stop[Stop without writing]
    Check -->|Terms changed| New[Save a new preview and action ID]
    New --> Offer
    Check -->|Same terms| Claim[Claim the action before writing]
    Claim -->|Expired after claim| Skip[Record that no change was made]
    Claim -->|Still valid| Write[App checks access and revision at commit]
    Write -->|Version conflict| Skip
    Write -->|Success| Receipt[Save the receipt]
    Write -->|Outcome unknown| Hold[Keep the claim pending]
```

Your service must prevent duplicate writes. If the outcome is uncertain,
[restore the original thread](docs/concepts/recovery.md) to look up the
receipt by action ID before offering a retry.

## Documentation

- [Developer guide](docs/README.md)
- [Models and structured output](docs/README.md#models-and-structured-output)
- [MCP and authorization](docs/README.md#mcp-and-authorization)
- [Build and test](CONTRIBUTING.md#build-and-check)
