# Input and output reference · Python

### Handle an invalid or pending reply

Check for [pending approval](../python/agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

Each [`Attachment`](../reference/python.md#attachment) dictionary accepts these fields.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `media_type` | string | Yes | — | MIME type. |
| `data` | bytes | Yes | — | File contents. |
| `filename` | string | No | None | Nonblank when present. |
