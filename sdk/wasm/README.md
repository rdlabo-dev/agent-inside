# Standalone WebAssembly (Experimental)

Run a typed lookup with the shared Rust runtime in a JavaScript host.
No npm package, framework, server or TypeScript compiler is needed.
This target ships a WebAssembly binary **and** the matching wasm-bindgen
ES modules. It is not a WASI executable. Your host provides the model,
review, permissions, persistence and actual tool calls.

## Build and try

The experimental target is Node.js 22.23.3 with ES modules, Rust 1.100.1
and wasm-bindgen 0.2.105. Browser hosts are outside the tested scope.
Run the [offline example](example.mjs) from the repository root.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.105 --locked --bin wasm-bindgen
sh sdk/wasm/build.sh
node sdk/wasm/example.mjs
```

Expect `12 bottles`. Node reads the local binary with `readFile` and passes
its bytes to `initialize`. Copy the generated `sdk/wasm/dist` directory as one
unit. Follow the [Wasm guide](../../docs/wasm/README.md) to connect your
own lookup, switch models and check permissions in the SQLite example.

## Check the SDK

Run `sh sdk/wasm/check.sh` for a clean build, examples and tests. For the
same replay as CI, run `npm ci`, `sh eval/turn/build-host.sh` and then
`sh sdk/wasm/check.sh "$PWD/runtime"` for the cross-binding replay.

Both APIs release their native handle through `Turn.close()`. Use
`Turn.open(undefined, catalogJSON)` to inherit the runtime step limit.
The agent uses the same default unless you specify
`maxSteps`. The [scripted reads](../../test/fixtures/tool-contract/agent-reads.v1.json)
and [argument corrections](../../test/fixtures/tool-contract/argument-correction.v1.json)
exercise every review verdict, SKU-specific evidence and revoked access
through `Agent.run`. Only the generation instructions, tool and reply
constraints, review proposal, rubric and projected evidence go to the model.

The repository Verify job
checks handwritten modules with Prettier, ESLint and dependency-cruiser.
Run `npm run lint` after `npm ci` to check for import cycles and imports
from TypeScript SDK source modules under `sdk/typescript/*/src/`.
To repeat the style checks after `npm ci`, run
`npx prettier --check 'sdk/wasm/*.mjs'` and
`npx eslint 'sdk/wasm/*.mjs' --max-warnings 0`. Generated code stays in
`dist` and is excluded from both checks.
