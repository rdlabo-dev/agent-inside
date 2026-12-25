# Input and output API reference (TypeScript)

## Invalid answers and pending approval

When the [result status](typescript-agent.md#result) is `completed`, read the answer from `output`. For `pending`, show the proposal and wait for the user’s decision.

If the answer fails schema validation, the SDK retries once within the remaining budget, asking only for an answer. It never saves invalid answers. A valid shape cannot establish factual accuracy. Use the service’s receipt to confirm a booking change.

## Attachment fields

Pass an array of `File` values or objects with the following properties in `files`. See the [photo and menu example](../typescript/agent.md#attach-images-and-pdfs).

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `mediaType` | string | Yes | — | MIME type. |
| `data` | Uint8Array | Yes | — | File contents. |
| `filename` | string | No | `File.name` for files | Nonblank when present. |

## Check file support before sending

Limit file count, size and content in your app before calling the SDK. Check that both the model and reviewer support every format. If the AI SDK warns about an unsupported feature when sending attachments, the turn stops because a file may be missing.

## What stays in the conversation

The SDK sends files with each generation and review call in this turn. The thread stores the conversation, which may include details inferred from the files. Send the files again when needed because the SDK does not store attachments. The JSON chat endpoint accepts text only.
