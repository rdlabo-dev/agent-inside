# Developer guide

Start with the [TypeScript](typescript/README.md) or [Python](python/README.md) table lookup.
Ask for a table for four, then ask “For six?” and check that the answer changes.

| I want to… | TypeScript | Python |
| --- | --- | --- |
| Give chat access to an existing function | [Define a tool](typescript/tools.md) | [Define a tool](python/tools.md) |
| Use my own model | [Choose a connection](typescript/providers/README.md) | [Choose a connection](python/providers/README.md) |
| Connect my frontend to chat | [Fetch handler](typescript/http.md) | [Starlette handler](python/http.md) |
| Continue after a restart | [Save a conversation](typescript/conversations.md#persist-a-conversation) | [Save a conversation](python/conversations.md#persist-a-conversation) |
| Show a price before saving a change | [Preview and approve](typescript/confirmation.md) | [Preview and approve](python/confirmation.md) |
| Recover a lost response | [Recover a turn](typescript/execution.md) | [Recover a turn](python/execution.md) |
| Render validated data | [Typed results](typescript/structured.md) | [Typed results](python/structured.md) |
| Limit model spending | [Track usage](typescript/usage.md) | [Track usage](python/usage.md) |
| Share a lookup with an MCP client | [Serve tools](typescript/mcp.md) | [Serve tools](python/mcp.md) |

For exact signatures, see the [TypeScript](typescript/reference.md) and [Python](python/reference.md) references.
Compare [SDK behavior](sdk-differences.md), inspect the [tool contract](tool-contract.md)
or follow [one turn](architecture.md#the-turn-loop).
