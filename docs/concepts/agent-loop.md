# Agent Harness

“What would four guests cost?” and “Change my booking to four” both yield `guests: 4`. A schema can validate the number. It cannot tell which operation the guest requested.

## Tool review

In chat, the model can answer, ask for clarification or propose a call. The SDK validates the arguments and requests a review against the conversation. A rejected proposal can be corrected within the turn budget. A read supplies evidence for the next step. A change pauses for [human approval](approval.md).

## Answer review

With actions available, a reply based on estimates or missing tool evidence gets an additional check for unsupported claims. Ordinary read-only replies skip this review. A completed turn alone cannot prove a write succeeded. Check the [service receipt](recovery.md#verify-the-receipt).

## Execution

The [shared Rust runtime](../../runtime/BOUNDARIES.md) decides when to review, retry or stop. Each SDK calls models and tools. The app controls access and commits changes. MCP clients run their own loop.

A turn allows up to five generation requests. Generation and review share the [token budget](../guides/http.md).

## Choose a conversation lifetime

Use [Agent](../core.md#agent) for one question or [Thread](../core.md#thread) for follow-ups, approval and recovery.
