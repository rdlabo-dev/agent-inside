# Agent Inside documentation

[Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) · [TypeScript quickstart](typescript/README.md) · [Python quickstart](python/README.md)

## Concepts

[Motivation](concepts/motivation.md) · [One Tool, Three Ways](concepts/tools.md) · [Agent Harness](concepts/agent-loop.md) · [Standards](concepts/standards.md) · [Benchmarks](concepts/benchmarks.md)

## API

| | TypeScript | Python |
| --- | --- | --- |
| Tool | [`tool`](typescript/README.md) | [`@tool`](python/README.md) |
| Agent | [`createAgent`](typescript/agent.md) | [`Agent`](python/agent.md) |
| MCP Server | [`createMcpServer`](typescript/mcp.md) | [`create_mcp_server`](python/mcp.md) |

<a id="guides-by-language"></a>

## Guides

### Models and structured output

- Models — [TypeScript](typescript/models.md) · [Python](python/models.md)
- [Context](guides/context.md) · [Paging](guides/context.md#paging) · [Observing calls](guides/context.md#observing-calls)
- Inputs and outputs — [TypeScript](typescript/inputs.md) · [Python](python/inputs.md)

### Approval and recovery

- [How approval works](concepts/approval.md) · [Implement in TypeScript](typescript/drafts.md) · [Implement in Python](python/drafts.md)
- [Recovery](concepts/recovery.md)

<a id="http"></a>
<a id="mcp-and-authorization"></a>

### HTTP and MCP

[Chat requests and responses](guides/http.md) · [MCP authorization](guides/authorization.md)

## SDK Reference

[TypeScript](api/README.md) · [Python](api/python.md)

## Examples

[Booking in TypeScript](../test/booking.ts) · [Booking in Python](../test/booking.py) · [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Upgrade to 0.3

[TypeScript migration](typescript/migration.md) · [Python migration](python/migration.md)
