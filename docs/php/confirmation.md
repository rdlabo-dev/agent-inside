# Confirm a change in PHP

Use a booking service bound to the current reservation, a configured
[model](providers/README.md) and the original question.
Supply a [Journal](../../sdk/php/src/Journal.php) for one operation scoped
to the authenticated user and tenant. Use a distinct, stable operation ID
as the business idempotency key. Keep the question and record in trusted
storage and preserve JSON object types when loading them.

```php
use AgentInside\Agent;
use AgentInside\Tool;
use AgentInside\TurnStopped;

$update = Tool::action(
    execute: fn(int $guests, string $expectedVersion, string $idempotencyKey) =>
        $booking->updateOnce($guests, $expectedVersion, $idempotencyKey),
    preview: fn(int $guests) => $booking->quote($guests),
    name: 'updateBooking',
);
$agent = new Agent($model, [$update], contractVersion: 'booking-v1',
    authorize: fn(string $name): bool => $booking->canEdit());

try {
    $answer = $agent->run($question, $journal);
} catch (TurnStopped $stop) {
    if (!$stop->pending) {
        throw $stop;
    }
    // Keep the full pending record on the server. Show only the public quote.
    $quote = $stop->pending->previewResult;
}
```

- Match preview and execution inputs by name, type and required status.
  Input order can differ. Keep `$expectedVersion` and `$idempotencyKey`
  last on the execution method only.
- Return a revision, summary, changes and optional warnings from the quote.
  Present the target, changes and warnings. Keep revision and operation IDs private.
- On explicit consent, load the exact record shown to that person and call
  `$agent->run($question, $journal, approved: $record)`. Never accept a record
  supplied by the browser or model. If the quote changes, show the new
  interruption. On refusal, close the operation in the host.
- Implement `replace` as an atomic compare-and-swap. Verify ownership, expiry
  and current rights in the same transaction before accepting a claim.
  Return false for a stale record. Never return null on a failed load.
- Enforce the version and idempotency key in the service. Return a public
  string receipt or `['status' => 'version_conflict']` for a rejected write.
  After a lost response, keep the claim and resume with the same journal.
  Look up the business ledger in `reconcile`. Return `completed` with public
  `text` only on proof of success, `not_executed` on proof of no effect,
  or `unknown` otherwise. Do not issue a new write to reconstruct a receipt.

The [fixture tests](../../sdk/php/tests/agent.php) use an in-memory journal
for illustration.

See [conversations](conversations.md) for operation identity across requests
and [TypeScript confirmation](../typescript/confirmation.md) for interrupts.
