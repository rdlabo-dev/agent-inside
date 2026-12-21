# Get a typed answer

In [first.mjs](README.md), keep the agent and Zod import. Replace the
initial run and its logging inside `if (import.meta.main)` with this block.

```ts
const output = z.strictObject({ message: z.string(), options: z.array(z.string()) });
const turn = await agent.run('Which tables are available for four tonight?', { output });
if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
console.log(turn.output.options);
```

Expect 7 pm and 8 pm in `options`. The schema checks the shape. Confirm availability
with the booking service before saving. Use `thread.run` for follow-ups.

## Share a public reply with the client

Keep the schema in a shared module. Only include fields that callers can see.
For an in-memory HTTP example, keep the `output` declaration above and
replace the run with this code. Import `createAgentClient` from
`@agent-inside/core/client` at the top of the file.

```ts
const client = createAgentClient({
  endpoint: 'https://example.test/chat',
  async fetch(url, init) {
    const turn = await agent.run(new Request(url, init), { output });
    if (turn.finishReason !== 'completed') return turn.toResponse();
    return turn.toResponse({ serialize: ({ message, options }) => ({ message, options }) });
  },
  replySchema: output,
});
const result = await client.send('Which tables are available for four tonight?');
if (result.finishReason === 'completed') console.log(result.data.options.join(', '));
```

The client validates the public reply and infers `options` as `string[]`.
In production, move the request handler to the server and omit the client
`fetch` override. Keep credentials, context and tool results on the server. For interactive controls, [validate the proposal](screen.md#optional-controls)
against the actions the caller can currently take.

Use a Standard Schema validator with a Draft 2020-12 JSON Schema input
converter. Zod 4.5.4+ in the 4.x line provides both. For Valibot use
`toStandardJsonSchema(schema)` from `@valibot/to-json-schema`. A missing
converter fails before inference. Invalid answers consume generation
attempts. Check `finishReason` before reading `output`. A declined write
can return a notice in `text` without a typed value.
