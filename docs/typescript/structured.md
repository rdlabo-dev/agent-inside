# Get a typed answer

Use your [AI SDK model](providers/README.md#ai-sdk) with the tools from the [table lookup](README.md).
Pass a schema on the run that needs data for a screen.

```ts
import { createAgent } from '@agent-inside/core/ai-sdk';
import { z } from 'zod';
import { tools } from './first.mjs';

const agent = createAgent({ model, tools });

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
