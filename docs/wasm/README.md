# Standalone WebAssembly (Experimental)

Ask how many red bottles are left. The [offline example](../../sdk/wasm/example.mjs)
runs the Rust turn engine in Node.js and supplies a scripted model. No API
key, npm package or TypeScript compiler is needed.

## Run the first lookup

Use Node.js 22.23.3, Rust 1.100.1 and wasm-bindgen 0.2.105. From the repository root:

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.105 --locked --bin wasm-bindgen
sh sdk/wasm/build.sh
node sdk/wasm/example.mjs
```

Expect `12 bottles`. Change the red stock in the example and run it again.
Only the JavaScript lookup changes. Keep the generated ES modules and
Wasm binary together. This prototype targets Node.js, with no tested browser
or WASI entry point.

## Use it in your app

1. [Bind a read to a shop](tools.md) and [connect a model](providers/README.md).
2. [Ask again after a sale](conversations.md) and [check the examples](examples.md).
3. Check the limits for [approval and recovery](confirmation.md) and [MCP](mcp.md).

See the [Agent API](api.md) and [API index](reference.md).

[TypeScript guide](../typescript/README.md)
