# Agent Inside developer guide

This guide covers the 0.3 API. Start with one existing lookup. Use it in your app, in chat or over MCP.

## Guides by language

| Task | TypeScript | Python |
| --- | --- | --- |
| Calculate a price locally | [Get started](typescript/README.md) | [Get started](python/README.md) |
| Ask a question | [Chat](typescript/README.md#ask-in-chat) | [Chat](python/README.md#ask-in-chat) |
| Preview and approve a change | [Booking example](typescript/drafts.md) | [Booking example](python/drafts.md) |
| Upgrade from 0.2 | [Migration](typescript/migration.md) | [Migration](python/migration.md) |

## Models and structured output

Choose a model, send files or request a typed reply in [TypeScript](typescript/models.md) or [Python](python/models.md).

## MCP and authorization

Expose selected tools and verify callers in [TypeScript](typescript/mcp.md) or [Python](python/mcp.md).

## Compare chat and MCP offline

Try the [Playground](../playground/README.md) or run the [TypeScript](typescript/README.md#compare-chat-and-mcp-offline) or [Python](python/README.md#compare-chat-and-mcp-offline) example from source. Change the price in one function and compare all three results.

## Continue a conversation

[Choose a conversation lifetime](concepts/agent-loop.md#choose-a-conversation-lifetime) for a single request, existing app history or a thread shared across instances.

## Concepts

- [Tools](concepts/tools.md) — What can the caller see and do?
- [Agent loop](concepts/agent-loop.md) — How does a question become a tool call?
- [Approval](concepts/approval.md) — Which terms did the guest agree to?
- [Recovery](concepts/recovery.md) — Did the booking change when the response was lost?
