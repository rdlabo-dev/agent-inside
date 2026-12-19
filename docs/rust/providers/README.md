# Connect a model to Rust

The experimental crate has no bundled provider, streaming client or billing
integration. Start with [scripted_model](../../../sdk/rust/examples/inventory.rs).
To connect your own model, supply a synchronous callback accepting the
question and a borrowed JSON request. Keep network calls, credentials,
timeouts and cost controls in your application.

| Request | What the callback returns for the stock example |
| --- | --- |
| `generate` with no evidence | `{"calls":[{"name":"stock","args":{"sku":"red"}}]}` |
| `review` with the proposed call | A JSON string such as `"accept"` chosen using `rubric` |
| `generate` with the stock result | `{"text":"12 bottles"}` |

Wrap the JSON value in `Ok` or return an error to stop. Both phases receive
offered tools and projected evidence. Forward the generation instructions
and respect the offered tools. If `generate.rejectedArguments` is present,
use it to correct the proposal against the question. A rejected SKU is
never a lookup result.

The runtime handles dispatch. Ordinary text completes without another review.
A model verdict cannot grant permission or human consent.

See the [Rust API](../api.md) and [TypeScript provider adapters](../../typescript/providers/README.md).
