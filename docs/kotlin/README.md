# Use Agent Inside from Kotlin/JVM (experimental)

Ask “How many red bottles?”, sell one at checkout and ask again.
The [inventory app](../../examples/kotlin/Inventory.kt) runs offline with a scripted model. No API key is needed.

On Linux or macOS, set `JAVA_HOME` to JDK 21. Install Rust 1.100.1 with Cargo, a C compiler, `curl`, `unzip` and `shasum`. The script downloads Kotlin 2.5.0 and Gson 2.13.2 and checks their SHA-256 digests. From the repository root run

```sh
sh sdk/kotlin/check.sh --example
```

Look for `12 bottles -> 11 bottles`. The signed-in shop starts with 12.
The app checks that the other shop’s 99 bottles stay private and that each question triggers one lookup.

This is a desktop source experiment. There is no Maven artifact, Android package or stable JNI ABI.
The high-level agent supports synchronous reads with a string SKU and an integer count.

## Next steps

- [Use your own stock function](tools.md) and [connect a model](providers/README.md).
- [Ask a second question](conversations.md) or [test corrections](examples.md).
- Check the boundaries for [approval](confirmation.md) and [MCP](mcp.md) before exposing more operations.
- See the [Agent API](api.md) and [source reference](reference.md).

[TypeScript guide](../typescript/README.md)
