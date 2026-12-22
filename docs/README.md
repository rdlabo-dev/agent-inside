# Agent Inside documentation

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [Agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

<a id="guides-by-language"></a>
<a id="api"></a>
<a id="models-and-structured-output"></a>

## SDK guides

### TypeScript

- [Tool](typescript/README.md)
- [Agent](typescript/agent.md)
- [Models](typescript/models.md)
- [Inputs and outputs](typescript/inputs.md)
- [Approval](typescript/approval.md)
- [MCP server](typescript/mcp.md)

### Python

- [Tool](python/README.md)
- [Agent](python/agent.md)
- [Models](python/models.md)
- [Inputs and outputs](python/inputs.md)
- [Approval](python/approval.md)
- [MCP server](python/mcp.md)

<a id="guides"></a>

## Shared guides

- [Context and history](guides/context.md)
  - [Paging](guides/context.md#paging)
  - [Observing calls](guides/context.md#observing-calls)
- <a id="approval-and-recovery"></a>[Approval](guides/approval.md)
- [Recovery](guides/recovery.md)
- <a id="http"></a><a id="http-and-mcp"></a><a id="mcp-and-authorization"></a>[Chat over HTTP](guides/http.md)
- [MCP authorization](guides/authorization.md)

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- [Booking in TypeScript](../test/booking.ts)
- [Booking in Python](../test/booking.py)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

<a id="sdk-reference"></a>

## API reference

- [TypeScript](reference/typescript.md)
- [Python](reference/python.md)

## Upgrade to 0.3

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
