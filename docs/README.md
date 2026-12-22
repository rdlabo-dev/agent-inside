# Agent Inside developer guide

This guide covers the 0.3 API. Start with one existing lookup. Use it in your app, in chat or over MCP.

[Open the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) and select **5 guests** in **Restaurant**. Only 8 pm remains available. Switch to **MCP** to see which inputs and outputs the tool exposes.

## Guides by language

| Task | TypeScript | Python |
| --- | --- | --- |
| Calculate a price | [Get started](typescript/README.md) | [Get started](python/README.md) |
| Ask a question | [Chat](typescript/README.md#ask-in-chat) | [Chat](python/README.md#ask-in-chat) |
| Preview and approve a change | [Booking example](typescript/drafts.md) | [Booking example](python/drafts.md) |
| Look up signatures | [TypeScript API](api/README.md) | [Python API](api/python.md) |
| Upgrade from 0.2 | [Migration](typescript/migration.md) | [Migration](python/migration.md) |

## Models and structured output

Choose a model, send files or request a typed reply in [TypeScript](typescript/models.md) or [Python](python/models.md).

## MCP and authorization

Expose selected tools and verify callers in [TypeScript](typescript/mcp.md) or [Python](python/mcp.md).

## Continue a conversation

[Choose a conversation lifetime](concepts/agent-loop.md#choose-a-conversation-lifetime) for a single request, existing app history or a thread shared across instances.

## Concepts

- [Tools](concepts/tools.md) — What can the caller see and do?
- [Agent loop](concepts/agent-loop.md) — How does a question become a tool call?
- [Approval](concepts/approval.md) — Which terms did the guest agree to?
- [Recovery](concepts/recovery.md) — Did the booking change when the response was lost?
