# Standards

A tool validates values locally. Models and MCP clients also need a description of the values they can send. Agent Inside derives both from [TypeScript schemas](../typescript/README.md#schemas) or [Python annotations](../python/README.md#schemas).

The [chat endpoint](../guides/http.md) uses Fetch in TypeScript and ASGI in Python. The app chooses how to authenticate requests and store conversations.

External clients use [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) and run their own agent loop. [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) covers access to protected resources. The app checks permissions for each operation and collects [approval](approval.md) for the specific change.
