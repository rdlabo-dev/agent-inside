# Context and permissions

Keep caller-supplied inputs separate from identity, permissions and service clients. Build `context` from the authenticated request and give it only the operations this caller may use.

| Decision | TypeScript | Python |
| --- | --- | --- |
| Public tool | `enabled: true` | `enabled=True` |
| Check access | `enabled: (ctx: Context) => ctx.allowed` | `enabled=lambda ctx: ctx.allowed` |
| Pass context | `await agent.run(question, { context })` | `await agent.run(question, context=context)` |

Recheck access in the service at execution, including after approval. Keep private fields out of the public result. The [TypeScript](../../test/tools.ts) and [Python](../../test/tools.py) examples return times and prices while excluding a private note.

## Schemas

### TypeScript

Direct tools accept [Standard Schema V1](https://standardschema.dev/) validators, including async ones. For model tools, structured answers and MCP, use a schema that also implements Standard JSON Schema V1. The HTTP handler uses the same tool schemas as `agent.run()`. See the [ArkType example](../../test/standard.mjs) for an HTTP lookup without Zod.

Define tool arguments as objects. Zod objects retain strict key checking. With other validators, configure the schema to reject undeclared fields when needed. Model calls use draft-07 for inputs. Tool results and MCP use draft-2020-12. Use transforms with a representable output schema and keep them deterministic so approval can revalidate the original input.

### Python

Declare the public result in the return annotation. The [booking example](../../test/booking.py) uses a `TypedDict` for the receipt. Keep the host's `context` keyword-only so it stays out of model arguments.
