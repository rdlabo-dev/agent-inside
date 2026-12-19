# Use Agent Inside from Rust (Experimental)

Ask “How many red bottles are left?” from a native Rust application.
Expose an existing lookup and let the shared runtime validate the proposed
read before your callback runs.

## Try the stock lookup

From the repository root, use Rust 1.100.1 on desktop. The
[inventory example](../../sdk/rust/examples/inventory.rs) uses an in-memory
store and a scripted model. No provider key or Python installation is needed.

```sh
cargo run --locked --manifest-path sdk/rust/Cargo.toml --example inventory
```

Expect `Red bottles before sale: 12, after sale: 11`. The application sells
one bottle between two questions. Each question runs a fresh lookup.

## Use it in your app

For a Cargo project next to this checkout, add these dependencies to
`Cargo.toml`. Adjust the path for your layout. The crates are unpublished,
so keep `sdk/rust` and `runtime` at the same revision.

```toml
[dependencies]
agent-inside = { path = "../agent-inside/sdk/rust" }
serde_json = "1"
```

Start with the [stock tool](tools.md) and the [model callback](providers/README.md).
See [examples and checks](examples.md) for runnable tests.

## Choose a workflow

- [Agent API](api.md) and [Rust reference](reference.md) cover synchronous reads.
- [Conversations](conversations.md) explains how to handle follow-ups without a thread.
- [Confirmation](confirmation.md) describes host responsibilities for low-level writes.
- [MCP](mcp.md) covers sharing a business operation with an external server.

Compare the [TypeScript quickstart](../typescript/README.md) or [Python quickstart](../python/README.md).
