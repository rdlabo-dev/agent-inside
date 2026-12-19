# Share the lookup over MCP (Experimental)

The standalone module has no MCP server or transport. To offer the same
inventory to an external assistant, keep the database lookup in the app.
Wrap it as a [Wasm read](tools.md) for the local agent and register that
application function separately with the [TypeScript MCP server](../typescript/mcp.md).

Resolve the shop from each authenticated request. Recheck access at call
time even if discovery previously listed the lookup. Return only the
quantity to an external client. Keep the raw turn and its receipts private.

[TypeScript guide](../typescript/mcp.md) · [Wasm overview](../wasm/README.md)
