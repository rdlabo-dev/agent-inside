# Confirm a change from a Rust host

The read agent cannot reserve a bottle. Keep the sale in the app, as in
the [inventory example](../../sdk/rust/examples/inventory.rs). A successful
stock lookup or an accepted proposal provides no evidence of a sale.

A host experimenting with the low-level [Turn API](reference.md) owns the
journal, user interaction and actual write. The wire format is private.
For a reservation, use these steps.

1. Bind the pending record to the authenticated principal and shop. Show
   the product, quantity and consequences before obtaining consent.
2. On resume, recheck permissions and the current preview. Obtain new
   consent if material details change.
3. Atomically claim the approved operation before dispatch. Enforce the
   expected version and idempotency key in the business service.
4. After a lost response, reconcile the saved claim against the service
   before considering another write.

The [shared replay](../../test/native/check.mjs) checks pending approval,
scope changes and recovery without a second dispatch. It cannot guarantee
exactly-once effects in an external system.

See [TypeScript confirmation](../typescript/confirmation.md) for a higher-level workflow.
