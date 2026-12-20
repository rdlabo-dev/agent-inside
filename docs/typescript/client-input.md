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
    { type: 'image', mediaType: 'image/png', data: new Uint8Array(await file.arrayBuffer()) },
  ],
});
```

Use `readAgentRequest` from `@agent-inside/core` for a custom endpoint.
It reads a Fetch `Request` once and returns `{ message, context }`. Pass
`message` to `agent.run` after validating the attachments. Treat `context`
as untrusted application input and select only expected fields. Obtain
identity, permissions and token limits from the authenticated server session.

Authenticate and limit the total request size before parsing. Fetch buffers
multipart bodies. The decoder checks the [attachment limits](providers/README.md)
and matches each file to its declared MIME type. Verify the actual bytes on
the server. The JSON field `body` contains the ordered `message.content`
parts with binary data omitted. Each binary part has a corresponding file
field `part-N`, where N is its zero-based index among all parts, including text.

The client sends the original parts in `message`. Supply additional
application fields through `client.send(message, { body: { storeId } })`.
The first argument takes precedence over `body.message`. The server reads
these extra fields as untrusted `context` from `readAgentRequest`.
Keep bytes out of application context and history. A later inspection needs
the file again. For interrupted runs see [durable attachments](execution.md#durable-attachments).
