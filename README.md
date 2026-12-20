# Agent Inside

**Let users ask what would change, then decide whether to go ahead.**

Agent Inside adds AI chat to existing apps with SDKs for TypeScript and Python.
Define a tool once. The harness reviews proposed calls, runs the tool loop
and pauses for approval when required. For example, your app can reuse
its pricing logic to show a guest the new total before they confirm a
booking change. You can share the same lookups with external assistants
over MCP.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) without installing anything or using an API key.

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Examples

Start with an authorized `venue` and your app’s `model`. For a runnable example,
choose [TypeScript](docs/typescript/README.md) or [Python](docs/python/README.md).

### TypeScript

Pass an AI SDK model directly. For Workers bindings or a custom transport,
use the [direct provider entry](docs/typescript/providers/README.md).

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

const tables = await tools.tables({ guests: 4 });
const agent = createAgent({ model, tools });
const result = await agent.run('A table for four tonight?');
if (result.finishReason !== 'completed') throw new Error(result.finishReason);
console.log(result.text);
```

#### Share the same tools over MCP

Authorize each request before exposing the venue’s tools.

```js
import { createMcpServer } from '@agent-inside/mcp';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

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
agent = Agent(model, tools=tools)
result = asyncio.run(agent.run("A table for four tonight?"))
if result.finish_reason != "completed":
    raise RuntimeError(result.finish_reason)
print(result.text)
```

#### Share the same tools over MCP

Reuse the same `tools` list. Authenticate each request and check access to
the venue in middleware before it reaches this single-venue server.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
)
```

For a single question, `agent.run` leaves no saved conversation. For a
follow-up like “For six?”, call `agent.thread()` before the first question
and use `thread.run` for both turns in either SDK.

## How the harness runs a turn

The model proposes a step. The reviewer checks proposed tool calls against the request
before dispatch. Ordinary replies skip model review. The [shared Rust runtime](runtime/BOUNDARIES.md)
decides whether to execute, retry, pause or stop.

```mermaid
flowchart TD
    Request[Request and history] --> Context[Select context and enabled tools]
    Context --> Model[Model proposes a step]
    Model -->|Tool call| Call[Validate inputs and review intent]
    Model -->|Answer| Answer[Validate output when configured]
    Call -->|Rejected| Model
    Answer -->|Revise| Model
    Answer -->|Accepted| Reply[Reply to the guest]
    Call -->|Read or preview| Read[App looks up the booking or quote]
    Read -->|New evidence| Model
    Call -->|Approval required| Preview[Show the proposed change]
    Preview -->|Guest confirms| Check{Same terms?}
    Check -->|No| Preview
    Check -->|Yes| Save[App saves the change and issues a receipt]
```

- **Tool review.** Input and output schemas help the reviewer see why a
  booking ID is needed for a quote. A staff lookup might pass the same
  access checks and still be irrelevant.
- **Execution.** Independent reads can run in parallel. The quote waits for
  the booking ID. Retries use the remaining steps and token budget.
- **Recovery.** If a response is lost after saving, the harness can use
  your service’s receipt to recover the outcome without repeating the write.

## Why Agent Inside?

| Built-in TypeScript features | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP SDK 2.6](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | Agent Inside |
| --- | :---: | :---: | :---: |
| Agent execution loop | ✅ | — | ✅ |
| Stream answer text as it’s generated | ✅ | — | — |
| MCP client | ✅ | ✅ | — |
| MCP server | — | ✅ | ✅ |
| Human approval for tool calls in chat | ✅ | — | ✅ |
| Model review of proposed tool calls before execution in chat | — | — | ✅ |
| Shared tools and access rules for chat and MCP servers | — | — | ✅ |
| Opt-in read-only chat tool from an action’s preview | — | — | ✅ |
| Fresh approval when a preview changes in chat | — | — | ✅ |

✅ means the SDK or an official package provides the feature. A dash means
your app or another library supplies it. For example, the MCP SDK supports
[elicitation](https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation)
while the chat host decides when to require approval.

Agent Inside streams progress, then sends the final reply. Its optional
[AI SDK adapter](docs/typescript/providers/README.md#ai-sdk) currently targets
[AI SDK 7](sdk/typescript/core/package.json). The table compares standalone SDKs.

An [opt-in chat preview](docs/typescript/tools.md#ask-what-would-change)
shares the action’s `enabled` check. To give a quote its own access rule or
offer it over MCP, register a separate read that reuses the pricing logic.
Your app checks access and saves the change against the approved version.

## Documentation

| Topic | TypeScript | Python |
| --- | --- | --- |
| Getting started | [Install and run](docs/typescript/README.md) | [Install and run](docs/python/README.md) |
| Tools | [Define tools](docs/typescript/tools.md) | [Define tools](docs/python/tools.md) |
| Model providers | [Choose a connection](docs/typescript/providers/README.md) | [Choose a connection](docs/python/providers/README.md) |
| MCP server | [Share tools](docs/typescript/mcp.md) | [Share tools](docs/python/mcp.md) |
| Chat and approval over HTTP | [Fetch](docs/typescript/http.md) | [Starlette](docs/python/http.md) |
| Conversations | [Continue a conversation](docs/typescript/conversations.md) | [Continue a conversation](docs/python/conversations.md) |
| Usage and cost | [Limit token use](docs/typescript/usage.md) | [Limit token use](docs/python/usage.md) |
| Approval and recovery | [Pause and resume an action](docs/typescript/confirmation.md) | [Pause and resume an action](docs/python/confirmation.md) |
| Examples | [Browse examples](docs/typescript/examples.md) | [Browse examples](docs/python/examples.md) |
| API reference | [Agent API](docs/typescript/api.md) | [Agent API](docs/python/api.md) |

- [Browse by task](docs/README.md)
- [How a turn works](docs/architecture.md)
- [Shared tool contract](docs/tool-contract.md)
- [SDK differences](docs/sdk-differences.md)
