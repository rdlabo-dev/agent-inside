# Send text and attachments

A staff member can photograph a wine label and ask the assistant to read it.
Send the photo and question together to [your endpoint](http.md).

Use `createAgentClient` for a JSON reply or a progress stream. A string keeps
the JSON request shape `{ ...body, message }`. Text-only parts become a
single string joined with newlines. An image, audio clip or file switches the
request to multipart. Fetch sets the boundary.

```ts
import { createAgentClient } from '@agent-inside/core/client';

const client = createAgentClient({ endpoint: '/agent' });
const reply = await client.send({
  content: [
    { type: 'text', text: 'Read the label.' },
    { type: 'image', data: file },
  ],
});
```

Pass the selected `File` or a `Blob` directly. The client uses its MIME type
and replaces its filename with a part index. Supply `mediaType` when the
type is empty or when sending a `Uint8Array`. A conflicting type is rejected
before upload.

Use `readAgentRequest` from `@agent-inside/core/server` for a custom endpoint.
It reads a Fetch `Request` once and returns `{ message, body }`. Pass
`message` to `agent.run` after validating the attachments. Treat `body`
as untrusted application input and select only expected fields. Obtain
identity, permissions and token limits from the authenticated server session.

Authenticate and limit the total request size before parsing. Fetch buffers
multipart bodies. The decoder checks the [attachment limits](#attachments-with-ai-sdk-models)
and matches each file to its declared MIME type. Verify the actual bytes on
the server. The JSON field `body` contains the ordered `message.content`
parts with binary data omitted. Each binary part has a corresponding file
field `part-N`, where N is its zero-based index among all parts, including text.

The client sends the original parts in `message`. Supply additional
application fields through `client.send(message, { body: { storeId } })`.
The first argument takes precedence over `body.message`. The server reads
these extra fields as untrusted `body` from `readAgentRequest`.
Keep bytes out of application context and history. A later inspection needs
the file again.

## Attachments with AI SDK models

Declare the accepted MIME types and total byte limit for each eligible model.
Use the model ID reported by the SDK. Keep IDs unique across providers.

```ts
import { createAgent } from '@agent-inside/core';

const agent = createAgent({
  model: { routine: small, reasoning: vision, advanced: vision },
  decide,
  media: { [vision.modelId]: { mediaTypes: ['image/png'], maxBytes: 500_000 } },
});

const result = await agent.run({
  content: [
    { type: 'text', text: 'Describe the label.' },
    { type: 'image', mediaType: 'image/png', data: pngBytes },
  ],
});
```

Use trusted, validated bytes (`Uint8Array`) for image, audio and file parts.
The host verifies the file matches its declared MIME type. Core rejects conflicting image signatures before routing. Each request accepts
up to 32 parts and 10 MiB of binary data. Provider prompt limits still apply.
If no model accepts all attachments, the request rejects before loading history.
For requests with attachments, any SDK `unsupported` warning stops generation.
Usage still counts. The runtime discards the answer and any proposed operations
because providers choose their own warning labels.
If the difficulty exceeds the available tiers, generation stops.

By default only the generation model receives the bytes. Text reviewers can check relevance
and business evidence but cannot verify a transcription or visual observation.
Conversation history keeps placeholders and the answer, which can include
sensitive information. Send the attachment again for a new inspection.
Versioned action threads accept text only.

### Review images and audio

To check a transcription, visual observation or proposed operation against
the original input, opt in to a separate trusted reviewer. Declare its
accepted MIME types and total byte limit independently of generation.

```ts
import { createAgent } from '@agent-inside/core';

const agent = createAgent({
  model: vision,
  decide,
  media: { [vision.modelId]: { mediaTypes: ['image/png'], maxBytes: 500_000 } },
  reviewMedia: {
    mediaTypes: ['image/png'],
    maxBytes: 500_000,
    decide: trustedReviewer,
  },
});
```

Each proposal review can send the attachments again. Only configure a service
authorized to receive both the original input and the review evidence.
A custom decision callback receives a fresh ordered copy in `input.media`,
including text parts. Classification, compaction and text-only turns continue
to use `decide` without media. A review can reject an operation. Approval and
application permissions remain necessary for a write.

When enabled, media review requires every attachment to be an admitted image
or audio clip. A file part, an unsupported MIME type or an excessive byte count
rejects the request before inference. An SDK unsupported warning invalidates
the verdict and usage still counts. The operation cannot proceed on a
text-only fallback.

For a custom review callback, declare the settings with `satisfies AgentOptions`
from `@agent-inside/core` so TypeScript infers the decision input and signal.

[Verify model support offline](../../eval/README.md#verify-attachment-support).
