# Developer guide

[Run the booking demo offline](../README.md#run-the-booking-demo-offline) or jump to the step you need.
[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) with **Mock model** to explore without credentials.

| Task | TypeScript | Python |
| --- | --- | --- |
| Ask for a table for four, then ask “For six?” | [Run the lookup](typescript/README.md) | [Run the lookup](python/README.md) |
| Offer the same lookup to an external assistant | [Serve it over MCP](typescript/mcp.md) | [Serve it over MCP](python/mcp.md) |
| Limit results to the caller’s venue | [Check membership](typescript/tools.md#offer-a-tool-only-when-it-is-available) | [Check membership](python/tools.md#offer-a-tool-only-when-it-is-available) |
| Quote four guests without changing the booking | [Build a preview](typescript/tools.md#ask-what-would-change) | [Build a preview](python/tools.md#preview-a-change) |
| Ask before changing the booking to three | [Approve or decline](typescript/confirmation.md) | [Approve or decline](python/confirmation.md) |
| Send messages and decisions to one URL | [Fetch handler](typescript/http.md) | [Starlette handler](python/http.md) |
| Check what happened after a disconnect | [Recover a turn](typescript/execution.md) | [Recover a turn](python/execution.md) |

## Integrate with your app

| Task | TypeScript | Python |
| --- | --- | --- |
| Use an existing model | [Connections](typescript/providers/README.md) | [Connections](python/providers/README.md) |
| Continue after a restart | [Store a thread](typescript/conversations.md#persist-a-conversation) | [Store a thread](python/conversations.md#persist-a-conversation) |
| Render validated data | [Typed results](typescript/structured.md) | [Typed results](python/structured.md) |
| Limit model spending | [Track usage](typescript/usage.md) | [Track usage](python/usage.md) |
| Run local examples | [Examples](typescript/examples.md#run-locally) | [Examples](python/examples.md#run-locally) |
| Look up methods and options | [Agent API](typescript/api.md) | [Agent API](python/api.md) |
| Check exact signatures | [Reference](typescript/reference.md) | [Reference](python/reference.md) |

Compare [SDK behavior](sdk-differences.md), inspect the [tool contract](tool-contract.md)
or follow [one turn](architecture.md#the-turn-loop).
