# The agent harness

“How much would it cost for four?” and “Change my booking to four guests” can both produce the input `{ "guests": 4 }`. Both pass schema validation. Only the second request asks for a change.

## Choosing a model

Start with one model. For requests that vary in difficulty, configure three tiers and optionally choose a lightweight router. The router sees the current question once. The selected model then uses the authorized tools and conversation to answer. See the examples for [TypeScript](../typescript/agent.md#route-questions-by-difficulty) and [Python](../python/agent.md#route-questions-by-difficulty).

## Checking a tool call

For a price question, offer a lookup that calculates the total without changing the booking. The SDK checks tool availability and validates the arguments. If validation fails, no call in that batch runs. Within the remaining steps, the model can correct a call or ask for missing details, even when the final answer requires a schema. For example, when `guests` is missing, the correction can name the tool, field and expected integer type. The SDK omits rejected values and validator messages from the correction. It uses a general hint when it cannot match the issue to an offered field. A valid guest count can still be the wrong number, and a valid change can still be the wrong operation.

For “Change my booking to four only if we can keep our window table,” the SDK asks the model to check whether the same table is available for four. If the model cannot confirm this, it should explain why and skip the proposal. Your booking service must verify the same condition again before saving.

## Asking for user approval

For “Change my booking to four guests”, show the booking, guest count and new price. The harness saves the proposal and waits for the user's decision when approval is required.

```mermaid
flowchart TD
    Offer["Show the current total for four"] --> Choice{"User decision"}
    Choice -->|Reject| Stop["Keep the original booking"]
    Choice -->|Approve| Check{"Do the terms still match?"}
    Check -->|Yes| Save["App checks permissions and terms before updating"]
    Check -->|Terms changed| Offer
```

If the total rises from $200 to $220 while the user is reading the proposal, the harness asks again even though the guest count stayed the same. Committing the approved change requires no further model call.

## Checking the outcome

A quote supports the answer “The total is $200.” It cannot establish that the booking changed. The business service rechecks ownership, permissions and availability at commit time. Display the [service receipt](../reference/errors.md#when-the-outcome-is-unknown) to confirm an update.

The [benchmarks](benchmarks.md) measure task success, time and token usage.
