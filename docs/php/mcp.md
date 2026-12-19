# MCP with a PHP application

The experimental PHP SDK has no MCP server or transport. A PHP
`Tool` holds local callables and cannot be registered directly in another
language's MCP server.

If the same inventory service must be available to MCP clients, use the
[TypeScript MCP server](../typescript/mcp.md) or
[Python MCP server](../python/mcp.md) with a tool that calls the existing
service through your authenticated application API.

Keep shop selection and authorization in the service. For a lookup,
accept only the SKU from the client and return the allowed count. Check
that a request after permission loss fails even if the client listed
the tool earlier. For writes, require the same [human confirmation](confirmation.md)
and version check as the app. A PHP journal cannot be resumed by
a different SDK.
