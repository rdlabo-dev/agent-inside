# Agent Inside documentation

<a id="guides-by-language"></a>
<a id="sdk-guides"></a>
<a id="api"></a>
<a id="typescript"></a>
<a id="python"></a>
<a id="models-and-structured-output"></a>

## Start with one app function

A guest asks “How much for four?” Wrap your pricing function once. A form can pass the number directly, a chat model can extract it from the question, and an MCP client can request the same calculation. Your app checks access and calculates the price in all three cases.

Try the [TypeScript Quick Start](typescript/README.md) or [Python Quick Start](python/README.md). The direct call needs no API key.

## Go deeper

| What you want to do | TypeScript | Python |
| --- | --- | --- |
| Describe an existing function and validate its inputs and outputs | [`tool`](typescript/tools.md) | [`@tool`](python/tools.md) |
| Control who can see and call a tool | [`enabled`](typescript/tools.md#check-access-with-enabled-and-context) | [`enabled`](python/tools.md#check-access-with-enabled-and-context) |
| Keep a conversation across requests or use your own database | [`storage`](typescript/storage.md) | [`storage`](python/storage.md) |
| Show the effect of a change and ask for approval | [`preview`](typescript/approval.md) | [`preview`](python/approval.md) |
| Attach photos and documents | [`files`](typescript/inputs.md#files) | [`files`](python/inputs.md#files) |
| Get a typed reply | [`output`](typescript/inputs.md#output) | [`output`](python/inputs.md#output) |
| Choose a model or route questions by difficulty | [`model`](typescript/models.md) | [`model`](python/models.md) |
| Review proposed calls with a separate model | [`reviewer`](typescript/models.md#choose-a-reviewer) | [`reviewer`](python/models.md#choose-a-reviewer) |
| Handle approvals over MCP or add tools to an existing server | [MCP](typescript/mcp.md) | [MCP](python/mcp.md) |

## Concepts

- [Motivation](concepts/motivation.md)
- [One tool, three ways](concepts/tools.md)
- [Agent harness](concepts/agent-loop.md)
- [Standards](concepts/standards.md)
- [Benchmarks](concepts/benchmarks.md)

<a id="shared-guides"></a>

## Guides

- [Context and history](guides/context.md)
  - [Paging](guides/context.md#paging)
  - [Observing calls](guides/context.md#observing-calls)
- <a id="approval-and-recovery"></a>[Approval](guides/approval.md)
- [Recovery](guides/recovery.md)
- <a id="http"></a><a id="http-and-mcp"></a><a id="mcp-and-authorization"></a>[Chat over HTTP](guides/http.md)
- [MCP authorization](guides/authorization.md)

## Examples

- [Playground](https://docs.rdlabo.dev/projects/agent-inside/playground/)
- [Booking in TypeScript](../examples/typescript/booking.mts)
- [Booking in Python](../examples/python/booking.py)
- [NestJS and PostgreSQL](../examples/typescript/serverless-nestjs/README.md)

## Runtime support

- **TypeScript** examples are tested with Node.js 24.
- **Python** wheels support standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

<a id="sdk-reference"></a>

## API Reference

- [Agent · TypeScript](typescript/agent.md) · [Agent · Python](python/agent.md)
- [TypeScript](reference/typescript.md)
- [Python](reference/python.md)

<a id="upgrade-to-03"></a>

## Migration

- [TypeScript](typescript/migration.md)
- [Python](python/migration.md)
