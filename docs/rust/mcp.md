# Share a Rust lookup with MCP

The experimental Rust crate has no MCP server or client adapter.
`Agent::run` answers a question and `Turn::step` speaks a private runtime
protocol. Neither accepts MCP requests.

To offer the same stock lookup to external clients, keep the business
operation in your application. Bind it to [Tool::read](tools.md) for Rust.
If you already expose the operation through a service, a
[TypeScript MCP server](../typescript/mcp.md) can call that service.

Authenticate the MCP caller independently, scope the lookup to their shop
and select the fields they may receive. Recheck access when a call arrives,
even if the client previously listed the tool. Verify that a caller who
loses access cannot fetch a count by supplying the tool name directly.
