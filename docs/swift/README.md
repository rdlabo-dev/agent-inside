# Use Agent Inside from Swift (experimental)

Ask “How many red bottles?”, sell one at checkout and ask again.
The [inventory app](../../examples/swift/Inventory.swift) runs offline with a scripted model. No API key is needed.

Use an Apple silicon Mac, Swift 6.4.x with the native linker, and Rust 1.100.1 with Cargo. The script compiles in Swift 6 language mode. From the repository root run

```sh
sh sdk/swift/check.sh
```

Look for `12 bottles -> 11 bottles`. The signed-in shop starts with 12.
The app checks that the other shop’s 99 bottles stay private and that each question triggers one lookup.

This is a desktop source experiment. There is no SwiftPM release, iOS target or stable C ABI.
The high-level agent supports synchronous reads with a string SKU and an integer count.

## Next steps

- [Use your own stock function](tools.md) and [connect a model](providers/README.md).
- [Ask a second question](conversations.md) or [test corrections](examples.md).
- Check the boundaries for [approval](confirmation.md) and [MCP](mcp.md) before exposing more operations.
- See the [Agent API](api.md) and [source reference](reference.md).

[TypeScript guide](../typescript/README.md)
