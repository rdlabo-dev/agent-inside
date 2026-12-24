# Input and output API reference · Python

## Handle an invalid or pending reply

Check for [pending approval](../python/agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

Each [`Attachment`](../reference/python.md#attachment) dictionary accepts these fields.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |

## Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. The Chat Completions adapter sends images, WAV, MP3 and PDF. The Google adapter sends inline bytes. Provider limits still apply.

## What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.
