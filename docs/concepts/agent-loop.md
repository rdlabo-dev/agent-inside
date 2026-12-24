# Agent Harness

“What would dinner for four cost?” and “Change my booking to four” can both produce `{ "guests": 4 }`. The input schema accepts either. Only the second request asks for a change.

<a id="execution"></a>

The harness decides how to handle a model’s proposal. Both SDKs share the same [Rust runtime](../../runtime/BOUNDARIES.md) for turn decisions and handle model calls, tools and storage in the host language. MCP clients run their own loops.

## Model proposals

For a price question, the model can propose a lookup. For a change request, it can propose an action. The app supplies the available tools and verifies the caller’s permissions. Only the booking service can confirm that a change was saved.

## Tool review

Before a proposed tool runs, the SDK validates its arguments and asks a reviewer to compare the call with the request and conversation. By default the same model takes a second look. For a lookup with no supplied arguments, the reviewer checks the source and scope. When space permits, it can compare descriptions of other authorized reads. After a rejection, the model can correct the arguments or gather more evidence while the turn has budget left. The reviewer can reconsider an identical read once. If the model repeats a rejected change without a new read, the harness asks it to clarify the request or explain what it cannot verify.

```mermaid
flowchart TD
    P["Proposed call"] --> R{"Does it fit the request?"}
    R -->|No| Retry["Retry or stop"]
    R -->|Yes| A{"Access allowed?"}
    A -->|No| Stop["Stop"]
    A -->|Read| Evidence["Return public data to the model"]
    A -->|Change| Offer["Show a preview and pause"]
```

For “What would dinner for four cost?”, the reviewer should reject a booking change and accept a price lookup. Both use the same pricing rules.

## Answer review

An estimate can support “It would cost ¥20,000.” It cannot support “I've changed your booking.”

When actions are available, the harness checks answers without tool evidence for false claims that a change was made this turn. This check omits the app instructions and current screen data used during generation and tool review. Answers based on reads, including price estimates, skip this extra review. Show a saved change only from its action receipt. Answer review cannot enforce an output format. Use a schema for [structured replies](../README.md#models-and-structured-output).

## Human approval

A reviewer can be wrong. It cannot grant access or approve a write. When a change is proposed, the harness saves a preview and pauses. Your app submits the guest’s decision with the action ID of the current, unexpired preview, and no model runs during confirmation.

```mermaid
flowchart TD
    Offer[Show the saved preview] --> Decision{Guest decision}
    Decision -->|Decline| Decline[Record the refusal]
    Decision -->|Approve| Check[Recheck access and expiry, then compare previews]
    Check -->|Access lost or expired| Stop[Stop without writing]
    Check -->|Terms changed| New[Save a new preview and action ID]
    New --> Offer
    Check -->|Same terms| Claim[Claim the action before writing]
    Claim -->|Expired after claim| Skip[Record that no change was made]
    Claim -->|Still valid| Write[App checks access and revision at commit]
    Write -->|Version conflict| Skip
    Write -->|Success| Receipt[Save the receipt]
    Write -->|Outcome unknown| Hold[Keep the claim pending]
```

The app checks the approved revision when saving, and the [service receipt](../guides/recovery.md#verify-the-receipt) establishes what happened.

## Step limits and retries

On the last step, the model can reply or propose a change, but cannot request another lookup. If a structured reply fails validation and a step remains, the harness retries once without tools. If the revised reply fails validation or review, the turn stops.

## Trade-offs

A second opinion costs time and tokens. It can also reject a useful call. A turn allows up to five generation requests, and generation and review share a [token budget](../reference/http.md#limits). The [benchmarks](benchmarks.md) compare the outcome of the whole task with the cost of getting there.
