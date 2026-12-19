# Pause and recover a change (Experimental)

The high-level agent accepts reads only. Keep checkout in the app unless
you already have a host for the [raw turn protocol](../../runtime/README.md).
A review verdict cannot authorize a sale.

For a raw turn, bind the operation to the signed-in principal and shop.
Show the exact preview to the person deciding and persist the pending
record. On resume, check access, expiry and the preview again. A changed
quantity or fee requires fresh approval even at the same revision.

Claim the approved operation atomically before dispatch. Enforce the expected
version in the application and reuse the operation ID for deduplication.
If a response is lost, reconcile the claim with the business receipt
before attempting another write. The [replay](../../test/native/check.mjs)
simulates recovery without changing a real shop.

[TypeScript guide](../typescript/confirmation.md) · [Wasm overview](../wasm/README.md)
