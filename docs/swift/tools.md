# Read stock with Swift

Give the agent your existing count function. Bind the shop to the authenticated user before calling this helper.
Provide the two callbacks as in the [offline example](../../examples/swift/Inventory.swift).

```swift
import AgentInside

func ask(
  count: @escaping (String) throws -> Int,
  canRead: @escaping () -> Bool,
  generate: @escaping (Prompt) throws -> Proposal,
  review: @escaping (Prompt, Proposal) throws -> Verdict
) throws -> String {
  let stock = Lookup("stock", enabled: canRead, read: count)
  let agent = Agent(tools: [stock], generate: generate, review: review)
  return try agent.run("How many red bottles?")
}
```

Use a unique tool name. The model chooses the SKU. Check that the caller can read that item inside the count function.
An unknown SKU should raise an error. Returning zero would tell the shopper that an item is out of stock.

The agent checks `enabled` before offering a lookup, before dispatch and before disclosing results.
If access is revoked during the final answer, expect `TurnError.forbidden` instead of a count.
The [tests](../../sdk/swift/Tests.swift) exercise that timing.

The binding supplies a fixed schema. For multiple arguments, custom result shapes or actions, see [Python tools](../python/tools.md).

[TypeScript tools](../typescript/tools.md)
