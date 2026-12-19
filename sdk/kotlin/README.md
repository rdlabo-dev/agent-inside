# Kotlin/JVM desktop experiment

Run the [inventory app](../../examples/kotlin/Inventory.kt) from the checkout root. On Linux or macOS, set `JAVA_HOME` to JDK 21. Install Rust 1.100.1 with Cargo, a C compiler, `curl`, `unzip` and `shasum`. The script downloads Kotlin 2.5.0 and Gson 2.13.2 and checks their SHA-256 digests.

```sh
sh sdk/kotlin/check.sh --example
```

Expect `12 bottles -> 11 bottles` without a model key.
[Start with the Kotlin/JVM guide](../../docs/kotlin/README.md) or [connect a stock function](../../docs/kotlin/tools.md).
There is no Maven artifact, Android package or stable JNI ABI.

## Verify a change

Run `sh sdk/kotlin/check.sh` for tests and lint with ktlint 1.8.0. Set `KOTLINC` to use Kotlin 2.1.21 or 2.5.0 locally. `GSON_JAR` and `KTLINT_JAR` can point to matching local JARs. Compiler warnings fail the build.

The [check script](check.sh) builds the contracts alone, then with the wire adapter, before linking the native runtime.
It removes its temporary build directory on exit.
For additional checks see [native replay](../../docs/kotlin/examples.md) and [source reference](../../docs/kotlin/reference.md).
