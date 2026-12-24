# Input and output API reference · TypeScript

## Handle an invalid or pending reply

Check for [pending approval](../typescript/agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

These fields describe an object in `files`.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `mediaType` | string | Yes | — | MIME type. |
| `data` | Uint8Array | Yes | — | File contents. |
| `filename` | string | No | `File.name` for files | Nonblank when present. |

## Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

## What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.
