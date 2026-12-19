# Swift desktop experiment

Run the [inventory app](../../examples/swift/Inventory.swift) from the checkout root. Use an Apple silicon Mac, Swift 6.4.x with the native linker, and Rust 1.100.1 with Cargo. The script compiles in Swift 6 language mode.

```sh
sh sdk/swift/check.sh
```

Expect `12 bottles -> 11 bottles` without a model key.
[Start with the Swift guide](../../docs/swift/README.md) or [connect a stock function](../../docs/swift/tools.md).
There is no SwiftPM release, iOS target or stable C ABI.

## Verify a change

The same command runs `swift format lint --strict`, compiles with `-swift-version 6 -warnings-as-errors` and runs [tests](Tests.swift). The app, tests and replay link the same module. Only tests use `@testable`.

The [check script](check.sh) builds the contracts alone, then with the wire adapter, before linking the native runtime.
It removes its temporary build directory on exit.
For additional checks see [native replay](../../docs/swift/examples.md) and [source reference](../../docs/swift/reference.md).
