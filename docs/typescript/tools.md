# Define tools that share application services

A tool defaults to a read. A preview or approval policy identifies an action. Import `ToolKind` from `@agent-inside/core` to declare a role explicitly. Use `kind: ToolKind.Proposal` for a draft without a handler.

Use a read to answer a question, a [proposal](screen.md) to draft an edit,
or an [action](#ask-what-would-change) to save a confirmed change.
You can also [call a tool from your own code](direct-tools.md).

## Look up tables

Use the guest’s authorized venue for this request. The model supplies
the party size. Your app decides which restaurant to query.
Define the arguments with `inputSchema` and the public result with
`outputSchema`. Here the caller supplies a positive guest count and
receives a list of times.

```ts
import { tool } from '@agent-inside/core';
import { z } from 'zod';

const tables = tool({
  enabled: true,
  description: 'Find tables tonight',
  inputSchema: z.object({ guests: z.int().min(1) }),
  outputSchema: z.array(z.string()),
  execute: ({ guests }) => venue.findTables(guests),
});
```

If your existing function already accepts `{ guests: number }`, pass
`execute: findTables` directly. For a function taking a number, keep the
one-line adapter above. For chat alone you can omit `enabled` and
`outputSchema`. MCP requires an explicit access rule.

Pass `tools: { tables }` to `createAgent` or [serve the same lookup over MCP](mcp.md).
For a shared server, resolve the venue from the authenticated caller on every
request. Return only the times the caller may see.

If the function takes no arguments, omit `inputSchema`. Core supplies an
empty object schema and rejects extra arguments before calling the function.
This lookup needs no schema library.

```ts
import { tool } from '@agent-inside/core';

const listGroups = tool({
  description: 'List accessible groups.',
  execute: () => getGroups(),
});
```

## Offer a tool only when it is available

Build the tools once. Load the current membership and venue once per request
and pass them in the host context. Both chat and MCP infer that context from
the same map.

```ts
import { tool, type Tools } from '@agent-inside/core';
import { z } from 'zod';

type Context = { canViewTables: boolean; venue: Venue };

export const tools = {
  tables: tool({
    description: 'Find tables tonight',
    inputSchema: z.object({ guests: z.int().min(1) }),
    outputSchema: z.array(z.string()),
    enabled: ({ canViewTables }) => canViewTables,
    execute: ({ guests }, { context }) => context.venue.findTables(guests),
  }),
} satisfies Tools<Context>;
```

Use your application's `Venue` type. Replace the public tools in a TypeScript
module, omit the direct demo call and pass `{ context }` to `chat.run`. Pass `tools` to both constructors.
For manual access use `agent.run(message, { context })` and
`mcp.handle(request, { context })`. With authentication,
supply context through the existing access policy.

For MCP, set `enabled` explicitly. Use `true` for all authenticated members. Chat and direct calls allow omission for public tools.
A synchronous predicate can run more than once. Keep it free of I/O and
side effects. Disabled tools are hidden from the model and MCP list, and
direct calls are blocked. Keep authorization and target checks in your service.
Availability can only narrow access.

The effective tool set partitions conversation history. After an access change,
hide the old transcript and start a new thread. If the same tools expose
different records, also [start a new conversation](http.md#per-user-tool-permissions).
For a complete read and write pair, see [inventory tools](../../examples/typescript/inventory-tools.ts).

## Ask what would change

A guest asks “What would four cost?” The booking service quotes ¥19,500
for four, up ¥8,000 from ¥11,500 for two. On the server, supply your existing
`BookingService` as `context.booking` for the guest’s selected reservation.
Its `quote` method reads the current booking and calculates the new total
without saving anything.

```ts
import { tool, type Tools } from '@agent-inside/core';
import { z } from 'zod';

type BookingContext = { booking: BookingService; canChange: boolean };

const bookingTools = {
  update: tool({
    enabled: ({ canChange }) => canChange,
    description: 'Change the party size of the selected booking',
    inputSchema: z.strictObject({ guests: z.int().min(1) }),
    outputSchema: z.object({ guests: z.int(), totalJPY: z.int() }),
    async previewInChat({ guests }, { context }) {
      const { revision, date, current, totalJPY } = await context.booking.quote(guests);
      return {
        revision, summary: `Change the booking for ${date}?`,
        changes: {
          guests: { before: current.guests, after: guests },
          totalJPY: { before: current.totalJPY, after: totalJPY },
        },
      };
    },
    execute({ guests }, { context, expectedVersion, idempotencyKey }) {
      return context.booking.change(guests, { expectedVersion, idempotencyKey });
    },
    toModelOutput: receipt => ({ guests: receipt.guests, totalJPY: receipt.totalJPY }),
    reply: receipt => `Booking updated for ${receipt.guests} guests. Total ¥${receipt.totalJPY}.`,
  }),
} satisfies Tools<BookingContext>;
```

Import `createAgent` from `@agent-inside/core` and use your [server model](http.md#connect-the-model). For a quote, call
`await createAgent({ model, tools: bookingTools }).run('What would four cost?', { context })`
with the guest’s [authorized context](http.md#per-user-tool-permissions).
Check for ¥19,500, no pending approval and two guests still booked.
For “Change it to three,” [pause for confirmation](confirmation.md)
and show the returned changes. Bind the revision to the booking and quoted
price. On approval, `booking.change` must recheck access, verify that revision
and apply the change once per idempotency key in the same transaction.
The service returns the confirmed guest count and total in yen. Only those
two fields of the receipt are projected for output validation.

Use `preview: quote` for approval only. Choose `previewInChat: quote` instead
when the same information may also be shared in response to a price question.
With `previewInChat: quote`, a price question uses a read with the same input
and `enabled` rule. It returns only `summary`, `changes` and `warnings`.
The read never consumes approval or calls `execute`. Give the preview
read-only services. Include only fields the caller and model may see.

Chat prefixes the action name with `preview_` and keeps the first 64 characters.
Choose distinct names within this limit. For MCP or different access rules,
register a separate read that calls the same pricing service.

An explicit change request gets a fresh preview even after a quote.
Keep consequential writes behind approval. The service must check the
quoted total against the caller’s spending limit.

Use `summary` for the target. Put facts that affect a decision into
`changes`. Each entry has a `before`, an `after`, or both. A nested value
keeps a deadline together with its time zone and fee. Use `warnings` for
uncertainty, such as delivery that cannot be guaranteed. Omit unknown
values instead of treating them as zero. Include any side effects the guest
should know about before confirming.

```js
const additionalChanges = {
  notification: { after: { channel: 'email', recipients: 3 } },
  cancellation: { after: { through: '2026-12-23T23:59:59+09:00', feeJPY: 0 } },
}
```

## Validate inputs

The root `tool` accepts Standard Schema validators that also expose a JSON
input schema. It works without Zod or the AI SDK.

Pass `tools` directly to `createAgent({ model, tools })` or `createMcpServer({ name, version, tools })`.
A shared map must avoid the agent's reserved names `ask_user`, `answer_question`
and `explain_blocker`. MCP-only maps do not reserve these names.

For model calls, a plain `z.object()` rejects undeclared fields
before Zod can strip them, including fields on nested objects and array
items. Use `z.discriminatedUnion()` with a literal or enum tag for overlapping
object variants. In a regular `z.union()`, a validator can coerce or replace
even a literal value. A call is rejected if a candidate branch could discard
a supplied field. For untagged unions, the parsed result must also retain
the supplied fields. For example, a fallback cannot turn
`[{ booking: "K8" }]` into `["current"]`. Move intentional field renames
inside the handler when using these unions. If a batch is rejected before
validation, the agent asks for clarification when an untagged union contains
an object or array whose fields it cannot verify. Use
`z.looseObject()` or `.catchall()` for intentionally open objects.

If an action or proposal includes an undeclared field, the agent can ask
for clarification. It cannot retry the operation by dropping that field
until the user provides new input. A lookup or an incorrect value for a
declared field can still be corrected within the turn.

## Validate the public result

Set `outputSchema` on a portable read to validate or transform its result
before paging, history or delivery to chat and MCP. The schema can be any
Standard Schema validator, including asynchronous ones. A failed validation
withholds the result.

```ts
const stock = tool({
  description: 'Check warehouse stock',
  inputSchema: z.object({ sku: z.string() }),
  execute: ({ sku }) => inventory.find(sku),
  outputSchema: z.object({ quantity: z.number().int() }),
});
```

For actions, `outputSchema` validates only the fields explicitly selected by
`toModelOutput`. If projection or validation fails after the write,
a direct call returns `{ status: 'completed', outputOmitted: true }`.
MCP returns `{ status: 'completed' }` for this failure. Never repeat the
write to obtain the missing output. For chat, use an
[Action reply](confirmation.md#action-replies).
Proposals cannot have an output schema.

Use fresh JSON values for concurrent reads. Copy shared buffers before returning
them, including nested values. Project custom objects into public fields.
The model and later history can see the returned fields. Keep private references
in the app and return only the data needed for the answer.

## Dates in portable tools

Use `z.iso.date()` for a reservation date. Chat and MCP pass the same
ISO value, such as `2026-12-20`. Show that value in the preview so the
person approving the change sees exactly which day will be updated.

For relative requests, supply the selected venue's business date from
trusted application state. For example, a restaurant still serving
Saturday's customers after midnight can use the following context.

```ts
await agent.run('How many bookings tomorrow?', {
  instructions: 'Business date: 2026-12-19 (Saturday). Weeks start Monday.',
});
```

If the business date or reference is unclear, ask for the missing detail
before looking up bookings. A schema checks the date's format. The app
must still enforce availability and other business rules.

### Ground user-supplied values

Describe each field and when to leave it empty in the tool schema. For example,
distinguish actual stock from a target or a proposed change. The operation
review checks the proposed values against the conversation before execution.
For sensitive inputs ask for the source excerpt too. Validate that it occurs
in the request and verify the record, unit and business constraints in the tool.

## Reading a long document

Use `paginate: true` for large JSON reads with a closed or stripping object
schema and field-level checks. Chat, MCP and direct calls then accept an
optional `cursor`. For native cursors or whole-object refinements, handle
paging yourself. For example, use `cursor: z.string().nullish()` with
`pageToolResult(await search(filters), cursor)` from `@agent-inside/core/tools`.

Recheck access on each page. Keep filters and ordering stable. A cursor
grants no access. Stop at a null cursor. When `restarted` is true, discard
earlier excerpts for that query. With the input name `cursor`, the runtime
also replaces those pages in model input and saved evidence. The journal
still records each read.

On the AI SDK path, `nextCursor` or a positive `nextOffset` keeps a routed
read available. Each page requires review and a step. Five steps allow four
pages and an answer without retries. For totals, return an aggregate if
the model cannot see all rows.

## How related reads are reviewed

A group lookup may supply the `groupId` a store lookup needs. With multiple
reads and at least one output schema, the reviewer can see field names,
types and arrays without record values. Summaries over 4,096 UTF-16 code
units are omitted. Matching fields never grant access. Validate the target
in your service and report missing evidence instead of guessing.

In a read-only catalog with multiple reads and a declared output schema,
a classifier can require evidence before an answer while keeping all
authorized reads available for prerequisites. Automatic routing skips
classification for this catalog when all tiers use the same model.
In other catalogs, a confident selection still narrows the first call
to the selected read.
