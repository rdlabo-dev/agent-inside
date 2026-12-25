# The agent harness

“How much would it cost for four?” and “Change my booking to four guests” can both produce the input `{ "guests": 4 }`. Both pass schema validation. Only the second request asks for a change.

The agent harness controls what the model sees, when a proposed tool call runs, and when to stop. Changing a booking through in-app chat involves two decisions.

| Who decides | Question |
| --- | --- |
| Reviewer | Does the operation the model proposed match the user's request? |
| User | Should the booking change to the proposed number of guests at the quoted price? |

Unless you specify a reviewer, the model that proposed the call usually reviews it against the request. Direct calls and MCP calls bypass the Agent Inside chat reviewer.

## Reviewing a tool call

Suppose the model proposes changing the guest count in response to “How much would it cost for four?” The number is correct, but the user asked for a price. Even someone with permission to change the booking may just want a quote.

Before calling the tool, the harness asks the reviewer to compare the proposed operation with the conversation. If the reviewer rejects the proposal, the model can choose a pricing tool or ask the user to clarify an ambiguous request.

## Asking for user approval

Now consider “Change my booking to four guests.” The reviewer may agree that the user requested a change, but the user has yet to see the new price.

For a tool that requires approval, the harness saves the proposal and waits for the user's decision.

```mermaid
flowchart TD
    Offer["Show the current total for four"] --> Choice{"User decision"}
    Choice -->|Reject| Stop["Keep the original booking"]
    Choice -->|Approve| Check{"Do the terms still match?"}
    Check -->|Yes| Save["App checks permissions and terms before updating"]
    Check -->|Terms changed| Offer
```

If the total rises from $200 to $220 while the user is reading the proposal, the harness asks again even though the guest count stayed the same. Committing the approved change requires no further model call.

## What a review can establish

A reviewer can make mistakes. The app verifies booking ownership and availability and rechecks permissions and conditions immediately before saving a change.

A quote supports the answer “The total is $200.” It cannot establish that the booking changed. Agents that handle changes also review answers. To verify that the update actually happened, check the [booking service's receipt](../reference/errors.md#when-the-outcome-is-unknown).

Reviews take time and tokens and can reject valid proposals. The [benchmarks](benchmarks.md) measure both task success and what it cost to achieve it.
