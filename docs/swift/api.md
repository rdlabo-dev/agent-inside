# Swift Agent API

Use the [stock example](tools.md) to wire a single read.
The public module is `AgentInside`.

| Call                            | Behavior                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `Lookup(_:enabled:read:)`       | Bind a single string argument to an integer result. The availability predicate defaults to true. |
| `Agent(tools:generate:review:)` | Register reads and [model callbacks](providers/README.md).                                       |
| `try agent.run(question)`       | Return a string synchronously. The Rust runtime owns the default step limit.                     |

Keep blocking I/O off the UI thread. An access failure raises `TurnError.forbidden`.
A runtime stop throws `TurnError.stopped` with its reason. Lookup and model errors can also propagate.
Do not convert errors into successful inventory answers.

## Native turn lifetime

Use this lower-level path only if the host drives every receipt itself.
The first step below starts an empty catalog and returns a JSON request.

```swift
import AgentInside

let turn = try Turn.open(steps: 1, catalogJSON: "[]")
defer { turn.close() }
print(try turn.step(#"{"value":null}"#))
```

Use one owner per turn. Send UTF-8 JSON receipts in order. Closing twice is safe.
A step after close raises `TurnError.closed`.
[Replay](examples.md) shows how to drive a longer sequence.

[TypeScript api](../typescript/api.md)
