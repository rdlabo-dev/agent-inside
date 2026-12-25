# @agent-inside/mcp

Expose explicitly enabled tools with `createMcpServer`. Supply trusted context on each request.

For actions, supply a `storage` factory scoped to the authenticated caller and an `approve` callback for host confirmation. If the host authorizes immediate execution for every exposed action, set `preview: false` and omit `approve`. Keep the storage factory.

[Set up a protected MCP endpoint](https://github.com/rdlabo-dev/agent-inside/blob/main/docs/typescript/authorization.md#protect-the-mcp-server-with-oauth)
