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

## What happens before a booking changes?

| The guest says | What the app does |
| --- | --- |
| “What would four cost?” | Shows ¥19,500 instead of the current ¥11,500. The booking stays at two guests. |
| “Change my booking to three.” | Shows the new total of ¥15,500 and asks for approval. |
| The guest confirms | Checks access and the quoted revision, then saves once. If the price changed, it asks again. |

### Run the booking demo offline

From the repository root, choose one SDK. Both demos use a scripted model
and a temporary SQLite database. Setup downloads dependencies. Running the
demo needs no API key or network connection.

**[TypeScript](examples/typescript/approval.mjs)** · Node.js 22.19+

```sh
npm ci
node examples/typescript/approval.mjs
```

**[Python](examples/python/recovery.py)** · CPython 3.12+ in a virtual environment, Rust for the source build

```sh
python -m pip install ./sdk/python
python -I examples/python/recovery.py
```

Check the quote and preview against the table above. Both demos simulate
approval and retry it. Look for `One change saved for three guests.`
[Add approval in TypeScript](docs/typescript/confirmation.md) or
[Python](docs/python/confirmation.md).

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

console.log(await tools.tables({ guests: 4 }));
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

Use a [connected model](docs/python/providers/README.md). Calling the function directly
uses ordinary Python. Your service checks permissions on every path.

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

## Documentation

[Follow the booking example or find a task](docs/README.md).
See [how a turn works](docs/architecture.md) and [where the SDKs differ](docs/sdk-differences.md).
