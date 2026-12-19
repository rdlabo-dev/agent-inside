# Share the stock service with MCP

The Kotlin/JVM experiment has no MCP server, client or catalog exporter.
Keep the [stock lookup](tools.md) in the app if the only caller is the desktop agent.

For an external assistant, put the same inventory service behind a supported [Python MCP server](../python/mcp.md).
The server must be able to reach the service independently of the desktop process.
Authenticate the external caller and select the shop on the server. Only the SKU belongs in the tool arguments.

Test with two shops. A north-shop token must never return the south shop’s count,
even if the client already knows the tool name. Revoke access between listing and calling and verify that the service receives no lookup.
The native turn receipt channel is private to the host.

[TypeScript mcp](../typescript/mcp.md)
