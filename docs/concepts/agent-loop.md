# Agent Harness

“What would dinner for four cost?” and “Change my booking to four” can both produce `{ "guests": 4 }`. The input schema accepts either. Only the second request asks for a change.

<a id="execution"></a>

The harness decides how to handle a model’s proposal. Both SDKs share the same [Rust runtime](../../runtime/BOUNDARIES.md) for turn decisions and handle model calls, tools and storage in the host language. MCP clients run their own loops.

## Tool review

Before a proposed tool runs, the SDK validates its arguments and asks a reviewer to compare the call with the request and conversation. By default the same model takes a second look. A rejected proposal can be corrected while the turn has budget left.

```mermaid
flowchart TD
    P["Proposed call"] --> R{"Does it fit the request?"}
    R -->|No| Retry["Retry or stop"]
    R -->|Yes| A{"Access allowed?"}
    A -->|No| Stop["Stop"]
    A -->|Read| Evidence["Return public data to the model"]
    A -->|Change| Offer["Show a preview and pause"]
```

For “What would dinner for four cost?”, the reviewer should reject a booking change and accept a read-only price preview. Both use the same pricing rules.

## Answer review

An estimate can support “It would cost ¥20,000.” It cannot support “I've changed your booking.”

When actions are available, the harness checks answers based on estimates or missing tool evidence for unsupported claims. Ordinary read-only replies skip this extra review.

## Human approval

A reviewer can be wrong. It cannot grant access or approve a write. The app shows the guest the terms, collects a decision and checks the approved revision when saving. The [service receipt](recovery.md#verify-the-receipt) establishes what happened.

## Trade-offs

A second opinion costs time and tokens. It can also reject a useful call. A turn allows up to five generation requests, and generation and review share a [token budget](../guides/http.md#limits). The [benchmarks](benchmarks.md) compare the outcome of the whole task with the cost of getting there.
