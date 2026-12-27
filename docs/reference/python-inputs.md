# Input and output API reference (Python)

## Invalid answers and pending approval

Check for [pending approval](python-agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

Each [`Attachment`](../reference/python.md#attachment) dictionary accepts these fields.

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |

## Check file support before sending

Limit file count, size and content in your app before calling the SDK. Check that every model that may receive the files supports their formats, including all three tiers if you use [routing](python-models.md#route-questions-by-difficulty). The Chat Completions adapter sends images, WAV, MP3 and PDF files inline. The Google adapter sends inline bytes. Provider limits also apply.

## What stays in the conversation

The SDK sends files with each request to the model proposing calls or writing the reply. Classification and history compression receive no files. The thread stores the conversation, which may include details inferred from the files. Send the files again when needed because the SDK does not store attachments. The JSON chat endpoint accepts text only.
