# Agent Inside

[TypeScript SDK](typescript/README.md) · [Python SDK](python/README.md) · [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)

## Concepts

- [Motivation](concepts/motivation.md) — Why start with an existing app?
- [Tools](concepts/tools.md) — What can the app, chat and MCP share?
- [Agent Harness](concepts/agent-loop.md) — When should a proposed call run?
- [Standards](concepts/standards.md) — Which parts can you bring from your stack?
- [Benchmarks](concepts/benchmarks.md) — What does each review cost and prevent?

## Core

[Tool](core.md#tool) · [Agent](core.md#agent) · [Thread](core.md#thread) · [MCP Server](core.md#mcp-server)

## Guides by language

| Task | TypeScript | Python |
| --- | --- | --- |
| Define a tool | [TypeScript](typescript/README.md#tool) | [Python](python/README.md#tool) |
| Edit and approve a draft | [TypeScript](typescript/drafts.md) | [Python](python/drafts.md) |
| Upgrade to 0.3 | [TypeScript](typescript/migration.md) | [Python](python/migration.md) |

[Context and permissions](guides/context.md) · [HTTP](guides/http.md) · [Approval](concepts/approval.md) · [Recovery](concepts/recovery.md)

### Models and structured output

Connect a model, send files or request a typed reply in [TypeScript](typescript/models.md) or [Python](python/models.md).

### MCP and authorization

Verify callers or add tools to an existing server in [TypeScript](typescript/mcp.md) or [Python](python/mcp.md).

## API Reference

[TypeScript](api/README.md) · [Python](api/python.md)

## Examples

In the [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/), choose **Restaurant** and **5 guests**. Only 8 pm remains. Switch to **MCP** to inspect the same tool.

[Booking in TypeScript](../test/booking.ts) · [Booking in Python](../test/booking.py) · [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)
