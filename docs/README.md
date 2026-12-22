# Agent Inside

Define a tool once. Call it from your app, use it in chat or expose it over MCP. [Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/).

## Concepts

[Motivation](concepts/motivation.md) · [Agent Harness](concepts/agent-loop.md) · [Standards](concepts/standards.md) · [Benchmarks](concepts/benchmarks.md)

## API

| API | TypeScript | Python |
| --- | --- | --- |
| Tool | [`tool`](typescript/README.md) | [`@tool`](python/README.md) |
| Agent | [`createAgent`](typescript/agent.md) | [`Agent`](python/agent.md) |
| MCP Server | [`createMcpServer`](typescript/mcp.md) | [`create_mcp_server`](python/mcp.md) |

## Guides by language

### Models and structured output

[TypeScript](typescript/models.md) · [Python](python/models.md)

### Approval and recovery

[Host guarantees](concepts/approval.md) · [Recovery](concepts/recovery.md) · [TypeScript](typescript/drafts.md) · [Python](python/drafts.md)

### HTTP

[Fetch and ASGI handlers](guides/http.md)

### MCP and authorization

[OAuth verification for TypeScript and Python](guides/authorization.md)

## API Reference

[TypeScript](api/README.md) · [Python](api/python.md)

## Examples

[Booking in TypeScript](../test/booking.ts) · [Booking in Python](../test/booking.py) · [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Upgrade to 0.3

[TypeScript](typescript/migration.md) · [Python](python/migration.md)
