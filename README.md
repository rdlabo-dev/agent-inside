# Agent Inside

**One set of tools for your app, its AI assistant and your MCP server.**

Agent Inside is an open-source SDK for **TypeScript** and **Python**.
Wrap the functions your app already uses. Share their input schemas and
access rules across chat and MCP, and let users approve changes before
your app saves them.

[Try the Playground without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](docs/typescript/README.md) · [Python quickstart](docs/python/README.md)

> This repository began as [Serverless NestJS](examples/typescript/serverless-nestjs/) in 2018 and became home to Agent Inside in 2026.

## Why Agent Inside?

| TypeScript feature | [AI SDK 7.1](https://vercel.com/blog/ai-sdk-7-1) | [MCP SDK 2.6](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | **Agent Inside** |
| --- | :---: | :---: | :---: |
| Agent loop | ✅ | — | ✅ |
| MCP server | — | ✅ | ✅ |
| Human approval in chat | ✅ | — | ✅ |
| Model review before tool calls | — | — | ✅ |
| Shared chat and MCP permissions | — | — | ✅ |
| Read-only tools from action previews | — | — | ✅ |
| Reapproval on preview changes | — | — | ✅ |
| MCP client | ✅ | ✅ | — |
| Live text streaming | ✅ | — | — |

✅ SDK or official package · — App or third-party library

Agent Inside streams progress and then the final reply. MCP
[elicitation](https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation)
can collect user input. The host decides which actions require approval.

### A price question or a booking change?

A guest asks **“What would it cost to change my booking to four?”**
They have permission to change it. Four is a valid party size. Calling
`updateBooking(4)` would still be a mistake.

Agent Inside reviews proposed tool calls against the conversation before
running them in chat. With a read-only preview, your assistant can quote
**¥19,500 for four** while the booking stays at two.

Now the guest says **“Make it three instead.”** The same pricing function
shows them the change from **¥11,500 to ¥15,500**. If the price changes
before they confirm, Agent Inside asks again. Your service checks access
and the approved version when it saves.

[TypeScript approval flow](docs/typescript/confirmation.md) · [Python approval flow](docs/python/confirmation.md) · [Run the booking demo](docs/README.md#run-the-booking-demo-offline)

Keep your AI SDK model in TypeScript. Chat review adds model calls, so
[measure the cost and latency](eval/README.md#compare-with-ai-sdk) for your workload.
If you only need an MCP server, both SDKs can serve tools without a model.

## Define a tool once

Your app already knows which tables are free. Let the model supply the
party size. Your server supplies the caller’s venue and permissions on
each request. The examples assume an authenticated user, your app’s `Venue`
service and a configured `model`.

### TypeScript

```ts
import { ToolKind, tool, type Tools } from '@agent-inside/core';
import { createAgent } from '@agent-inside/core/ai-sdk';
import { createMcpServer } from '@agent-inside/mcp';
import { z } from 'zod';

type Context = { canViewTables: boolean; venue: Venue };

export const tools = {
  tables: tool({
    kind: ToolKind.Read,
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    enabled: ({ canViewTables }) => canViewTables,
    execute: ({ guests }, { context }) => context.venue.findTables(guests),
  }),
} satisfies Tools<Context>;

const agent = createAgent({ model, tools });
const mcp = createMcpServer({ name: 'restaurant', version: '1.0.0', tools });

export function ask(question: string, user: Context) {
  return agent.run(question, { context: user });
}

export function serve(request: Request, user: Context) {
  return mcp.handle(request, { context: user });
}
```

### Python

```python
from agent_inside import Agent, ToolKind, tool
from agent_inside.mcp import create_mcp_server

@tool(kind=ToolKind.READ, enabled=lambda user: user.can_view_tables)
def tables(guests: int, *, context) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected at least one guest")
    return context.venue.find_tables(guests)

tools = [tables]
agent = Agent(model, tools=tools)
app = create_mcp_server(
    "restaurant", version="1.0.0", tools=tools, allowed_hosts=["booking.example.com"],
    context=lambda request: request.state.user,
)

async def ask(question, user):
    return await agent.run(question, context=user)
```

Revoke access and `tables` disappears from the model’s next set of tools. The MCP
server also hides it from `tools/list` and rejects calls by name. Keep
record-level checks in your venue service.

## Documentation

- [Developer guide](docs/README.md) · Connect a model, serve chat over HTTP or recover an interrupted change.
- [Architecture](docs/architecture.md#sharing-a-booking-action) · See which decisions stay in your app.
- [SDK differences](docs/sdk-differences.md) · Compare TypeScript and Python APIs side by side.

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
