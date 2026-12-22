# Agent Inside documentation

[Try the Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/) without an API key, or start with a tool in your language.

<a id="guides-by-language"></a>
<a id="api"></a>

## SDK guides

| Task | TypeScript | Python |
| --- | --- | --- |
| Define and call a tool | [`tool`](typescript/README.md) | [`@tool`](python/README.md) |
| Add in-app chat | [`createAgent`](typescript/agent.md) | [`Agent`](python/agent.md) |
| Expose tools over MCP | [`createMcpServer`](typescript/mcp.md) | [`create_mcp_server`](python/mcp.md) |
| <a id="models-and-structured-output"></a>Connect a model | [Models](typescript/models.md) | [Models](python/models.md) |
| Send files or request a typed reply | [Inputs and outputs](typescript/inputs.md) | [Inputs and outputs](python/inputs.md) |
| Preview and approve a change | [Approval](typescript/approval.md) | [Approval](python/approval.md) |
| <a id="upgrade-to-03"></a>Upgrade from 0.2 to 0.3 | [Migration](typescript/migration.md) | [Migration](python/migration.md) |
| <a id="sdk-reference"></a>Look up a signature | [TypeScript API](reference/typescript.md) | [Python API](reference/python.md) |

<a id="guides"></a>

## Shared guides

- [Context and history](guides/context.md) · [Paging](guides/context.md#paging) · [Observing calls](guides/context.md#observing-calls)
- <a id="approval-and-recovery"></a>[What the user approves](guides/approval.md) · [Recover an uncertain write](guides/recovery.md)
- <a id="http"></a><a id="http-and-mcp"></a><a id="mcp-and-authorization"></a>[Chat over HTTP](guides/http.md) · [MCP authorization](guides/authorization.md)

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [How the agent harness works](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

## Examples

[Booking in TypeScript](../test/booking.ts) · [Booking in Python](../test/booking.py) · [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)
