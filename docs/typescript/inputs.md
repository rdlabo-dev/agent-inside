# Inputs and outputs · TypeScript

A guest sends a dish photo and a PDF menu. Your app wants to display the matching dish name or “No match”. Pass both files and the expected reply shape to the same `agent.run` call. Your app supplies `agent`, the photo and the menu. Choose a model that supports both formats. Hosted calls may incur charges. This example uses Zod (`npm install zod`).

```ts
import { z } from 'zod'

const dish = await agent.run('Which dish on the menu is in this photo? Return null for the name if there is no match.', {
  files: [{ mediaType: 'image/jpeg', data: photoBytes }, menuPdf],
  output: z.strictObject({ dishName: z.string().nullable() }),
})
if (dish.status === 'completed') {
  console.log(dish.output.dishName ?? 'No match')
}
```

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

<a id="files"></a>

## Attach a photo and a menu with `files`

Pass files in order as `File`, a `Blob` with a media type or an [attachment object](#attachment-fields). Here `photoBytes` contains a JPEG and `menuPdf` is a PDF file.

### Check file support before sending

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

### What the conversation retains

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Request a typed reply with `output`

`output` describes the final reply your app receives. `z.strictObject` requires the `dishName` field and rejects extra fields. The SDK checks the JSON Schema type before generation. `nullable()` lets the model return `null` when no dish matches. For example, a match for Margherita pizza prints `Margherita`. A tool’s output schema separately checks the data its handler returns.

You can use either option on its own. Omit `output` for a text reply or omit `files` when the question needs no attachments.

### Handle an invalid or pending reply

Check for [pending approval](agent.md#result) before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.

## Attachment fields

These fields describe an object in `files`.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `mediaType` | string | Yes | — | MIME type. |
| `data` | Uint8Array | Yes | — | File contents. |
| `filename` | string | No | `File.name` for files | Nonblank when present. |
