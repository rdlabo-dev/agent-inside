# Read stock with Kotlin/JVM

Give the agent your existing count function. Bind the shop to the authenticated user before calling this helper.
Provide a Model implementation as in the [offline example](../../examples/kotlin/Inventory.kt).

```kotlin
import dev.agentinside.*

fun ask(model: Model, count: (String) -> Int, canRead: () -> Boolean): String {
    val stock = Read("stock", enabled = canRead, execute = count)
    return Agent(model, listOf(stock)).run("How many red bottles?")
}
```

Use a unique tool name. The model chooses the SKU. Check that the caller can read that item inside the count function.
An unknown SKU should raise an error. Returning zero would tell the shopper that an item is out of stock.

The agent checks `enabled` before offering a lookup, before dispatch and before disclosing results.
If access is revoked during the final answer, expect `SecurityException` instead of a count.
The [tests](../../sdk/kotlin/tests/Checks.kt) exercise that timing.

The binding supplies a fixed schema. For multiple arguments, custom result shapes or actions, see [Python tools](../python/tools.md).

[TypeScript tools](../typescript/tools.md)
