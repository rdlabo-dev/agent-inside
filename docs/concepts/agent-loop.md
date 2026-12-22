# Agent Harness

“What would dinner for four cost?” and “Change my booking to four” can both produce `{ "guests": 4 }`. The input schema accepts either. Only the second request asks for a change.

The harness is the part of Agent Inside that decides what to do with a model's proposal during a chat turn.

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

For “What would dinner for four cost?”, the reviewer should reject a booking change and accept a read-only price preview. Both use the same pricing rules.

## Answer review

An estimate can support “It would cost ¥20,000.” It cannot support “I've changed your booking.”

When actions are available, the harness checks answers based on estimates or missing tool evidence for false claims that a change was made this turn. This check omits the app instructions and current screen data used during generation and tool review. Ordinary read-only replies skip this extra review. Answer review cannot enforce an output format. Use a schema for [structured replies](../README.md#models-and-structured-output).

## Human approval

A reviewer can be wrong. It cannot grant access or approve a write. The app shows the guest the terms, collects a decision and checks the approved revision when saving. The [service receipt](../guides/recovery.md#verify-the-receipt) establishes what happened.

## Execution

The [runtime](../../runtime/BOUNDARIES.md) makes the same turn decisions in both languages. Each SDK handles model calls, tools and storage. The runtime suppresses duplicate reads and only accepts reviewed results as evidence. External MCP clients run their own loops.

## Trade-offs

A second opinion costs time and tokens. It can also reject a useful call. A turn allows up to five generation requests, and generation and review share a [token budget](../guides/http.md#limits). The [benchmarks](benchmarks.md) compare the outcome of the whole task with the cost of getting there.
