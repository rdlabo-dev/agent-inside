# Agent Inside

Give your app, its chat assistant and an MCP client access to the same function. Only in-app chat requires you to configure a model.

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [Run a TypeScript tool](typescript/README.md) · [Run a Python tool](python/README.md)

## Concepts

- [Motivation](concepts/motivation.md) — How reading wine labels led to an agent library.
- [One Tool, Three Ways](concepts/tools.md) — What stays in your service and what a tool adds.
- [Agent Harness](concepts/agent-loop.md) — Why a valid call can still be the wrong call.
- [Standards](concepts/standards.md) — Which parts of your stack you can reuse.
- [Benchmarks](concepts/benchmarks.md) — How to tell whether a review earns its cost.

## API

| | TypeScript | Python |
| --- | --- | --- |
| Tool | [`tool`](typescript/README.md) | [`@tool`](python/README.md) |
| Agent | [`createAgent`](typescript/agent.md) | [`Agent`](python/agent.md) |
| MCP Server | [`createMcpServer`](typescript/mcp.md) | [`create_mcp_server`](python/mcp.md) |

## Guides by language

### Models and structured output

Connect a model, pass files and request typed answers in [TypeScript](typescript/models.md) or [Python](python/models.md).

### Approval and recovery

[What the user approves](concepts/approval.md) · [TypeScript examples](typescript/drafts.md) · [Python examples](python/drafts.md) · [Recover a lost reply](concepts/recovery.md)

### HTTP

[Serve chat, approvals and recovery on one route](guides/http.md) with Fetch or ASGI.

### MCP and authorization

[Verify callers and map them to app permissions](guides/authorization.md).

## SDK Reference

Signatures and types for [TypeScript](api/README.md) and [Python](api/python.md).

## Examples

[Booking in TypeScript](../test/booking.ts) · [Booking in Python](../test/booking.py) · [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Upgrade to 0.3

[TypeScript migration](typescript/migration.md) · [Python migration](python/migration.md)
