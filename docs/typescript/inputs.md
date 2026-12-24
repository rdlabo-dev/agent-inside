# Attach files and get a typed reply · TypeScript

A guest sends a photo and a PDF menu. Ask for the name of the dish and display it in your app.

Use the agent and storage from [Quick Start](README.md#2-use-the-tool-in-chat) with a model that supports both files. Pass the photo as JPEG bytes (`photoBytes`) and the menu as a PDF `File` (`menuPdf`).

<a id="send-an-image"></a>
<a id="send-multiple-files"></a>
<a id="files"></a>

## Attach a photo and a menu

```ts
const dish = await agent.run('Which dish on the menu is in this photo? Return null for the name if there is no match.', {
  storage,
  files: [{ mediaType: 'image/jpeg', data: photoBytes }, menuPdf],
  output: z.strictObject({ dishName: z.string().nullable() }),
})
if (dish.status === 'completed') {
  console.log(dish.output.dishName ?? 'No match')
}
```

For a photo alone, remove the PDF from `files` and ask “What dish is this?”

Check file type and size before sending. Both the model and reviewer receive the files. Attach them again if the next turn needs them.

<a id="request-a-typed-reply"></a>

<a id="output"></a>

## Get a typed reply

`output` describes the final reply your app receives. `z.strictObject` requires the `dishName` field and rejects extra fields. The SDK checks the JSON Schema type before generation. `nullable()` lets the model return `null` when no dish matches. For example, a match for Margherita pizza prints `Margherita`. A tool’s output schema separately checks the data its handler returns.

You can use either option on its own. Omit `output` for a text reply or omit `files` when the question needs no attachments.

[Attachment fields and invalid replies](../reference/typescript-inputs.md)
