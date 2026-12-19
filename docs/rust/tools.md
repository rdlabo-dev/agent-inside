# Read stock from Rust

Resolve the signed-in shop in your application. Capture its inventory in a
closure so the model only supplies a SKU. This example borrows local state
and exposes only the quantity.

```rust
use agent_inside::Tool;
use serde_json::json;
use std::{cell::Cell, collections::HashMap};

let inventory = HashMap::from([("red", 12_u32)]);
let allowed = Cell::new(true);
let stock = Tool::read("stock", "sku", |sku| {
    let quantity = inventory.get(sku).ok_or("unknown SKU")?;
    Ok(json!(quantity))
})
.enabled(|| allowed.get());
```

Pass `[stock]` to [Agent::new](api.md). The binding declares one required
string argument and rejects extra keys. Validate business constraints and
record access inside your lookup. There is no output schema filter, so
select fields before returning the JSON value.

Without `enabled`, the tool is available by default. Disabled tools are
omitted at the start. Revoking access to an active tool stops the run,
including during final answer generation. A newly enabled tool becomes
available on the next run.

Use a read only for queries without side effects. See [confirmation](confirmation.md)
for changes and [TypeScript tools](../typescript/tools.md) for richer schemas.
