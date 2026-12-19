# Kotlin/JVM Agent API

Use the [stock example](tools.md) to wire a single read.
The public package is `dev.agentinside`.

| Call                           | Behavior                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `Read(name, enabled, execute)` | Bind a single string argument to an integer result. The availability predicate defaults to true. |
| `Agent(model, tools)`          | Register reads and [model callbacks](providers/README.md).                                       |
| `agent.run(question)`          | Return a string synchronously. The Rust runtime owns the default step limit.                     |

Keep blocking I/O off the UI thread. An access failure raises `SecurityException`.
Use unique nonblank names. Duplicate or blank names raise `IllegalArgumentException`. A runtime stop raises `IllegalStateException`.
Do not convert errors into successful inventory answers.

## Native turn lifetime

Use this lower-level path only if the host drives every receipt itself.
The first step below starts an empty catalog and returns a JSON request.

```kotlin
import dev.agentinside.Turn

fun firstRequest(): String =
    Turn.open(1, "[]").use { turn -> turn.step("""{"value":null}""") }
```

Use one owner per turn. Send UTF-8 JSON receipts in order. Closing twice is safe.
A step after close raises `IllegalStateException`.
[Replay](examples.md) shows how to drive a longer sequence.

[TypeScript api](../typescript/api.md)
