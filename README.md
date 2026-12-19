# Agent Inside

**Let users ask what would change, then decide whether to go ahead.**

Agent Inside adds AI chat to existing apps with SDKs for TypeScript and Python.
Define a tool once. The harness reviews proposed calls, runs the tool loop
and pauses for approval when required. For example, your app can reuse
its pricing logic to show a guest the new total before they confirm a
booking change. You can share the same lookups with external assistants
over MCP.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) without installing anything or using an API key.

## Examples

Both examples use your app’s `model` and a `venue` the caller can access.

### TypeScript

```js
import { ToolKind, createAgent, tool } from '@agent-inside/core';
import { z } from 'zod';

const tools = {
  tables: tool({
    kind: ToolKind.Read,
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

#### Share the same tools over MCP

Authorize each request before exposing the venue’s tools.

```js
import { createMcpServer } from '@agent-inside/mcp';

const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });
```

### Python

```python
import asyncio
from agent_inside import Agent

def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return venue.find_tables(guests)

agent = Agent(model=model, tools=[tables])
result = asyncio.run(agent.run("A table for four tonight?"))
if result.finish_reason != "completed":
    raise RuntimeError(result.finish_reason)
print(result.text)
```

#### Share the same tools over MCP

Authentication middleware supplies `request.state.user`.

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server(
    "restaurant", allowed_hosts=["booking.example.com"],
    tools=lambda request: [tables] if request.state.user.can_view(venue) else [],
)
```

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

| Task | [Vercel AI SDK](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent) | [Official MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | Agent Inside |
| --- | --- | --- | --- |
| Main use | Build a model-driven tool loop | Build MCP clients and servers | Run chat and serve MCP from the same app tools |
| Chat | Stream text as the model generates it | The host runs the conversation | Stream progress, then return the final reply |
| Before a tool runs | Configure [tool approval](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling) | The host and server enforce their policies | Review the proposed call against the request and pause for approval when required |
| If a quote changes during approval | Your app compares the terms | Your service checks the terms | The chat harness rechecks the preview and asks for fresh approval |
| MCP | [Connect to servers](https://ai-sdk.dev/docs/ai-sdk-core/mcp-tools) | Expose or consume tools, resources and prompts | Serve the same lookups and access rules you use in chat |

Already using AI SDK? You can [keep your model connection](docs/typescript/providers/README.md#ai-sdk)
and use Agent Inside for the tool loop. Your app still checks access and
saves the approved change against the current version.

The external assistant runs its own model loop. MCP exposes the tools you
register. To offer a quote over MCP, register a read that reuses the pricing
logic. Automatic previews are available only in chat.

## Documentation

| Topic | TypeScript | Python |
| --- | --- | --- |
| Getting started | [Install and run](docs/typescript/README.md) | [Install and run](docs/python/README.md) |
| Tools | [Define tools](docs/typescript/tools.md) | [Define tools](docs/python/tools.md) |
| Model providers | [Choose a connection](docs/typescript/providers/README.md) | [Choose a connection](docs/python/providers/README.md) |
| MCP server | [Share tools](docs/typescript/mcp.md) | [Share tools](docs/python/mcp.md) |
| Conversations | [Continue a conversation](docs/typescript/conversations.md) | [Continue a conversation](docs/python/conversations.md) |
| Approval and recovery | [Pause and resume an action](docs/typescript/confirmation.md) | [Pause and resume an action](docs/python/confirmation.md) |
| Examples | [Browse examples](docs/typescript/examples.md) | [Browse examples](docs/python/examples.md) |
| API reference | [Agent API](docs/typescript/api.md) | [Agent API](docs/python/api.md) |

- [How a turn works](docs/architecture.md)
- [Shared tool contract](docs/tool-contract.md)
- [SDK differences](docs/sdk-differences.md)
