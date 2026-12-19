# Keep checkout in the host

The Kotlin/JVM agent can read stock. It cannot propose a sale for approval or execute an action.
In the [example](../../examples/kotlin/Inventory.kt), checkout changes the count in app code between two questions.
A reviewer accepting a lookup grants no permission to sell anything.

For a sale, show the shop, SKU, quantity and consequences in the app.
After confirmation, check access and the expected version at the write. Deduplicate by operation ID.
If the response is lost, reconcile against a receipt before attempting another write.

The [Kotlin checks](../../sdk/kotlin/tests/Checks.kt) use the [approval fixture](../../test/fixtures/tool-contract/approval.v1.json) to block a changed fee even at the same revision. [Native replay](../../test/native/check.mjs) covers recovery.
These tests use synthetic records. With raw `Turn` the host must bind each saved record to its caller and scope, verify expiry and atomically claim the exact approved operation. Keep journal data away from the model.
For a high-level action API see [Python confirmation](../python/confirmation.md).

[TypeScript confirmation](../typescript/confirmation.md)
