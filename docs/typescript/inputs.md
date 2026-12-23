# Inputs and outputs · TypeScript

Pass `files` or `output` to `agent.run` for one turn. These examples use a [configured agent](agent.md).

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

## files

Pass files in order as `File`, typed `Blob` or an object with the fields below. Here `photoBytes` contains a JPEG and `menuPdf` is a PDF file.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `mediaType` | string | Yes | — | MIME type. |
| `data` | Uint8Array | Yes | — | File contents. |
| `filename` | string | No | `File.name` for files | Nonblank when present. |

```ts
await agent.run('Which dish on the menu is in this photo?', {
  files: [{ mediaType: 'image/jpeg', data: photoBytes }, menuPdf],
})
```

Enforce file counts, sizes and allowed content in your app before calling the SDK. Check that the model and reviewer both support every format. With attachments, an AI SDK unsupported-feature warning stops the turn because the warning may refer to a missing file.

Generation and review receive the files on every inference in this turn. The thread stores dialogue and can contain details inferred from the files. It never stores the attachments themselves. Supply them again if needed. The JSON chat endpoint accepts text only.

<a id="request-a-typed-reply"></a>

## output

Install Zod for this example with `npm install zod`.

Use an object schema for `output` to shape the final answer. The SDK checks the JSON Schema type before generation. A tool's output schema applies to the data returned by the service. For broad model support, require every field and forbid extras.

```ts
import { z } from 'zod'

const answer = await agent.run('Count the seats at two tables of four.', {
  output: z.strictObject({ count: z.int() }),
})
if (answer.status === 'completed') console.log(answer.output.count)
```

You can combine `files` and `output`. Check for pending approval before using the answer. Invalid answers get one answer-only retry within the remaining budget and are never saved. A valid shape cannot establish factual accuracy. Receipts come directly from the service without another generation.
