# Get a typed answer

In [first.mjs](README.md), replace the lines from `const chat = agent.thread()`
through the question loop with this code. Keep the existing agent and Zod import.

```ts
const output = z.strictObject({ message: z.string(), options: z.array(z.string()) });
const turn = await agent.run('Which tables are available for four tonight?', { output });
if (turn.finishReason !== 'completed') throw new Error(turn.finishReason);
console.log(turn.output.options);
```

Expect 7 pm and 8 pm in `options`. The schema checks the shape. Confirm availability
with the booking service before saving. Use `thread.run` for follow-ups.
Checkpointed turns require text output.

For HTTP, [select the public fields](invocation.md#get-a-typed-result) with
`toResponse({ serialize })`. For interactive controls, [validate the proposal](screen.md#optional-controls)
against the actions the caller can currently take.

Use a Standard Schema validator with a Draft 2020-12 JSON Schema input
converter. Zod 4.5.4+ in the 4.x line provides both. For Valibot use
`toStandardJsonSchema(schema)` from `@valibot/to-json-schema`. A missing
converter fails before inference. Invalid answers consume generation
attempts. Check `finishReason` before reading `output`. A declined write
can return a notice in `text` without a typed value.
