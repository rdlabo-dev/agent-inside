# Approval (TypeScript)

If a user asks “How much would it cost for four?”, the agent shouldn’t change the booking to four guests.

What if they explicitly ask, “Change my booking to four guests”?

If the change doubles the total from $100 to $200, the user may want to see the new price before deciding.

Agent Inside can pause before a tool runs and ask the user for approval.

> Change booking B42 for tonight?
> - Guests 2 → 4
> - Total $100 → $200
>
> Approve or reject

When the user approves the proposal, Agent Inside rechecks the price. If it has risen from $200 to $220, the SDK returns a new proposal for the user to approve. The booking stays at two guests until the user agrees to the new total.

This guide shows how to request approval for a change to the guest count and resume the operation on the terms the user approved.

[Try a price change and a second approval without an API key](https://docs.rdlabo.dev/projects/agent-inside/playground/?demo=restaurant&scenario=reapproval)

## Ask for approval before running a tool

Add a `preview` callback to the tool to ask for approval before updating the booking.

The tool separates preparing a proposal from applying the approved change.

| Step | Purpose | Changing a booking from two to four guests |
| --- | --- | --- |
| `preview` | Prepare a proposal for the user | Show how the total would rise from $100 to $200 while keeping the booking at two guests |
| `execute` | Apply the approved change | Verify that the approved terms still hold, then update the booking to four guests |

### Preview the change

Booking B42 is for two guests at $50 each. Your app identifies the booking and checks the user’s permissions. Pass both through the `booking` and `permission` fields of `Context`.

```ts id=approval-booking
const booking = { id: 'B42', guests: 2, total: 100, price: 50 }

type Context = {
  booking: typeof booking
  permission: 'none' | 'readonly' | 'readwrite'
}
```

<!-- text=approval-quote -->
First, define `quote()` to calculate the new total. It returns an object with three properties.

<!-- text=approval-fields -->
| Property | Purpose |
| --- | --- |
| `summary` | A short description of the proposal for the confirmation dialog |
| `changes` | The guest count and price before and after the proposed change |
| `revision` | A string combining the booking ID with the old and new guest counts and totals. The ID distinguishes bookings with identical guest counts and prices |

```ts id=approval-quote
function quote(booking: Context['booking'], guests: number) {
  const total = guests * booking.price
  return {
    revision: JSON.stringify([booking.id, booking.guests, booking.total, guests, total]),
    summary: `Change booking ${booking.id} for tonight?`,
    changes: {
      guests: { before: booking.guests, after: guests },
      total: { before: booking.total, after: total },
    },
  }
}
```

Check the quote for four guests.

```ts id=approval-inspect-quote
console.log(quote(booking, 4))
```

```json id=approval-quote-result
{
  "revision": "[\"B42\",2,100,4,200]",
  "summary": "Change booking B42 for tonight?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

<!-- text=approval-dialog -->
The opening dialog gets its question from the `summary` property and its guest counts and totals from `changes`.

### Apply the approved change

Define `updateBooking` to change the guest count. When you supply a `preview` callback, also set a stable `id` to identify the tool.

```ts id=approval-update-booking
import { tool, type ToolContext, VersionConflictError } from '@agent-inside/core'
import { z } from 'zod'

export const updateBooking = tool({
  id: 'booking.update',
  description: 'Change the guest count on a booking',
  enabled: (context: Context) => context.permission === 'readwrite',
  inputSchema: z.strictObject({ guests: z.int().min(1).max(4) }),
  outputSchema: z.object({ status: z.literal('completed'), text: z.string() }),
  preview: ({ guests }, { context }: ToolContext<Context>) => quote(context.booking, guests),
  execute({ guests }, { context, revision, actionId }) {
    if (!revision || !actionId || context.permission !== 'readwrite') {
      throw new Error('Approval and write access required')
    }
    const { booking } = context
    const current = quote(booking, guests)
    if (revision !== current.revision) {
      throw new VersionConflictError()
    }
    booking.guests = guests
    booking.total = current.changes.total.after
    return { status: 'completed' as const, text: `Guest count updated to ${guests}. The total is $${booking.total}.` }
  },
})
```

If the venue cannot seat four, raise an application error in `preview`. A direct call or `agent.run()` propagates the error. HTTP and MCP hide the exception details. No proposal is saved on an initial failure. If the check fails during approval, the booking stays unchanged and the original proposal remains pending.

When the user approves, the SDK calls `preview` again and compares `revision` with the value from the original proposal. The price could still change immediately after that check, so `execute` calls `quote()` again just before saving.

| When to check | What happens if the terms have changed |
| --- | --- |
| In `preview` at approval time | The SDK returns a new proposal with status `pending`. Ask the user for approval again |
| In `execute` just before saving | The app stops the update and signals `VersionConflictError`. The SDK returns `not_executed` to the caller |

Enforce availability and price checks atomically with the write, even with `preview: false`. Only signal `VersionConflictError` when you know the write did not happen. A direct immediate call with `preview: false` passes the exception to your app. If the write may have succeeded, check the original operation before retrying.

## Test what happens when the price changes

<!-- text=approval-test -->
Use assertions to verify that the booking stays unchanged until the user approves the new price.

### Check write access

Call `updateBooking` directly as a user with read-only access.

```ts id=approval-test-permissions
import assert from 'node:assert/strict'
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const reader: Context = { booking, permission: 'readonly' }
await assert.rejects(updateBooking({ guests: 4 }, { context: reader, storage }), /Access denied/)
assert.equal(booking.guests, 2)
```

With `readonly` permission, the call raises `Error: Access denied`. It creates no proposal and leaves the booking unchanged.

### Ask again when the price changes

Now call `updateBooking` for four guests as a user with write access. The `pending` status means the tool is waiting for the user’s decision. The booking is still for two.

```ts id=approval-propose
const context: Context = { booking, permission: 'readwrite' }
const initial = await updateBooking({ guests: 4 }, { context, storage })
assert.equal(initial.status, 'pending')
console.log(initial.changes) // Total $100 → $200

assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
```

Suppose the price per guest rises from $50 to $55 while the user is looking at the $200 proposal. Simulate the user selecting Approve by passing the `actionId` of the proposal on screen.

```ts id=approval-reprice
booking.price = 55
const revised = await updateBooking({
  actionId: initial.actionId, action: 'approve', context, storage,
})
assert.equal(revised.status, 'pending')
assert.notEqual(revised.actionId, initial.actionId)
assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
console.log(revised.changes) // Total $100 → $220
```

The status is `pending` again. The new proposal has a different ID and the original booking remains unchanged.

### Approve or reject

Show the new price. If the user approves it, pass `revised.actionId` this time.

```ts id=approval-approve
const result = await updateBooking({
  actionId: revised.actionId, action: 'approve', context, storage,
})
assert.equal(result.status, 'executed')
assert.equal(booking.guests, 4)
assert.equal(booking.total, 220)
```

To try rejecting the proposal, replace the final approval step with the following code and run the example again from the start.

```ts id=approval-reject
const result = await updateBooking({
  actionId: revised.actionId, action: 'reject', context, storage,
})
assert.equal(result.status, 'rejected')
assert.equal(booking.guests, 2)
assert.equal(booking.total, 100)
```

Compare the proposed total with the actual booking total at each step. The last two rows show the two possible outcomes for the $220 proposal.

| User action | Status | Guests booked | Booking total | Proposed total |
| --- | --- | ---: | ---: | ---: |
| Before any changes | — | 2 | $100 | — |
| Request a change to four guests | `pending` | 2 | $100 | $200 |
| Approve the $200 proposal after the price increase | `pending` | 2 | $100 | $220 |
| Approve the $220 proposal | `executed` | 4 | $220 | — |
| Reject the $220 proposal | `rejected` | 2 | $100 | — |

## Request approval in your app

You can use the same `updateBooking` tool you called directly in an [existing form](#request-approval-in-a-form), [AI chat](#request-approval-in-chat) or [MCP server](#request-approval-over-mcp).

The tool already calculates the new price and checks the approved terms. Each interface needs a way to show the proposal and pass the user’s decision back to the tool.

Try each example independently starting from the [`updateBooking` definition](#ask-for-approval-before-running-a-tool). Reset the booking after the price change test to two guests at $50 each, for a total of $100.

### Build a confirmation dialog

When the status is `pending`, identify the booking on screen and use `summary` and `changes` to show the dialog from the introduction. Display any `warnings` and convert `expiresAt` to a date and time so users know when the proposal expires.

The dialog and the tool use different values to identify the proposal and check its terms.

| Field | Where to define or find it | What it identifies |
| --- | --- | --- |
| `id` | Tool definition with `tool()` | The tool, here `booking.update` |
| `toolId` | Pending result | The tool that created the proposal |
| `threadId` | Result | The sequence of operations from the initial request through completion |
| `actionId` | Pending result | The specific proposal shown to the user |
| `revision` | Returned by `preview` and passed to `execute` | The booking and the terms the user is asked to approve |

A replacement proposal gets a new `actionId` even within the same thread. The pending result sent to the UI omits `revision`.

Check the authenticated user’s access to the booking on every read and write. Before opening the dialog, save the thread ID and the displayed proposal’s ID in the user’s session. Closing the dialog without deciding leaves the proposal pending.

If the flow spans multiple requests, use [persistent storage](storage.md#choose-a-storage-format). Rebuild `context` on each request from the authenticated user’s current permissions and the target booking.

### Request approval in a form

When the user selects Review changes, read the guest count from the form into `guests` and pass it to `updateBooking`. Build the arguments for approval or rejection on the server. Never forward model output or a raw request body directly to `updateBooking`.

```ts id=approval-form-offer
import { memoryStorage } from '@agent-inside/core'

const storage = memoryStorage()
const context: Context = { booking, permission: 'readwrite' }
const guests = 4

let offer = await updateBooking({ guests }, { context, storage })
if (!offer.threadId) {
  throw new Error('Missing thread ID')
}
```

On submission, retrieve the saved proposal `offer` from the user’s session. Put the ID shown on the form in `submittedActionId` and the user’s decision in the boolean `approved`. If the tool returns another pending proposal, replace the proposal and its ID in the session before refreshing the dialog.

```ts id=approval-form-decision
if (offer.status === 'pending') {
  if (submittedActionId !== offer.actionId || typeof approved !== 'boolean') {
    throw new Error('Review the current proposal')
  }
  const decision = await updateBooking({
    actionId: offer.actionId, action: approved ? 'approve' : 'reject', context, storage,
  })
  if (decision.status === 'pending') {
    offer = decision
  }
  console.log(decision.status)
}
```

### Request approval in chat

Register `updateBooking` with the chat agent. When a tool has a `preview` callback, `createAgent()` requires a `version`.

Here, `booking-v1` identifies the tool contract. At approval time, the SDK checks that the contract matches the one used to create the proposal. The thread version increments with each save, while `revision` reflects the terms of the quote.

```ts id=approval-chat-agent
import { createAgent, memoryStorage } from '@agent-inside/core'
import { openai } from '@ai-sdk/openai'

const storage = memoryStorage()
const context: Context = { booking, permission: 'readwrite' }
const agent = createAgent({
  model: openai('gpt-4.1'),
  tools: { updateBooking },
  version: 'booking-v1',
})
const chatResult = await agent.run('Change my booking to four guests.', { context, storage })
```

To [recover a missing first reply](storage.md#recover-a-missing-first-reply), save a UUID before sending the question and pass it as `newThreadId`. Restore with the same ID before submitting another request. For immediate writes through an agent or MCP, the SDK supplies an `actionId` without a `revision`. Use that ID to look up the receipt if the outcome is uncertain. Direct immediate calls need your app’s own request ID. A thread can contain multiple operations.

Show the proposal only to the user who can decide. To answer questions like “How much would it cost for four?”, register a separate read-only tool that uses the same pricing logic as `updateBooking`.

While the status is `pending`, `decide()` calls an app function, `confirmBookingChange()`, to open the dialog. Implement it to return `true` for approval, `false` for rejection or `undefined` if the user closes the dialog without deciding.

```ts id=approval-chat-decide
import type { Result } from '@agent-inside/core'

type Pending = Extract<Result, { status: 'pending' }>

async function decide(
  result: Result,
  confirmBookingChange: (offer: Pending) => Promise<boolean | undefined>,
) {
  while (result.status === 'pending') {
    const approved = await confirmBookingChange(result)
    if (typeof approved !== 'boolean') {
      break
    }
    result = await agent.run({
      actionId: result.actionId,
      action: approved ? 'approve' : 'reject',
      context,
      storage,
    })
  }
  return result
}
```

Pass the result of `agent.run()` and your `confirmBookingChange()` callback to `decide()`.

```ts id=approval-chat-result
const chatDecision = await decide(chatResult, confirmBookingChange)
if (chatDecision.status === 'executed') {
  console.log('Booking updated.')
}
```

If the tool returns `pending` again, the next iteration displays the new proposal. Closing the dialog exits the loop without sending a decision.

This example waits for the decision in the same process. If the decision arrives in a separate request, pass `agent.run()` a fresh `context` with the user’s current permissions.

### Request approval over MCP

An MCP server asks for a decision only once per tool call. If the price changes, each interface handles the new proposal differently.

| Interface | What happens when the price changes |
| --- | --- |
| Form | Refresh the dialog with the new proposal from `updateBooking` |
| Chat | `decide()` reopens the dialog with the new proposal from `agent.run()` |
| MCP | The client gets a tool error. The host retrieves the new proposal from the original thread and shows it to the user |

To register `updateBooking` on an MCP server, supply two functions from your app.

- `storageFor` returns a store scoped to the authenticated user and the target booking.
- `approve` shows the proposal to that user and returns `true` for approval or `false` for rejection. If the user closes the dialog, raise an exception to stop the decision. The MCP client receives a tool error and the proposal stays pending.

```ts id=approval-mcp-server
import { createMcpServer } from '@agent-inside/mcp'
import type { Result, ThreadStorage } from '@agent-inside/core'

type BookingOffer = Extract<Result, { status: 'pending' }> & {
  threadId: string
  context: Context
}

const version = 'booking-v1'

function createBookingServer(
  storageFor: (context: Context) => ThreadStorage,
  approve: (offer: BookingOffer) => Promise<boolean>,
) {
  return createMcpServer({
    name: 'restaurant',
    version,
    tools: { updateBooking },
    storage: storageFor,
    approve,
  })
}
```

<!-- text=approval-server -->
Pass both functions to `createBookingServer()`. For each request, check the user’s permissions and the booking, then pass them in `context` to `server.handle()`.

The host must collect the decision in a UI that only the authorized user can operate. Tool arguments or claims from the MCP client alone can’t establish approval. Before opening the dialog, record the tool ID, server version, thread ID and proposal ID against the user and booking.

#### Request approval again when the terms change

When a price change triggers a tool error, the new proposal is already in the original thread. The host should call `updateBooking.restore()` to retrieve it. Don’t resend `tools/call`.

Pass the saved thread ID, a fresh `context` after rechecking the user and booking, the store selector `storageFor` and a callback `confirmOffer` to the function below. Have `confirmOffer` show the latest proposal and return `true` to approve, `false` to reject or `undefined` if the user closes the dialog. Use the original server’s `version` for both restoration and the decision.

```ts id=approval-mcp-review
async function reviewBooking(
  threadId: string,
  context: Context,
  storageFor: (context: Context) => ThreadStorage,
  confirmOffer: (offer: BookingOffer) => Promise<boolean | undefined>,
) {
  const access = { context, storage: storageFor(context), version }
  const result = await updateBooking.restore(threadId, access)
  if (result?.status !== 'pending') {
    return result
  }

  const approved = await confirmOffer({ ...result, threadId, context })
  if (typeof approved !== 'boolean') {
    return result
  }
  return updateBooking({
    ...access,
    actionId: result.actionId,
    action: approved ? 'approve' : 'reject',
  })
}
```

Have `confirmOffer` record the new proposal ID before displaying it. If the user closes the dialog, exit without sending a decision. If a decision results in another `pending` response, ask the user to review the latest terms. If you can’t confirm the outcome, [check the original operation](#recover-when-no-response-arrives-after-approval).

## Manage pending proposals

Return to the [form example](#request-approval-in-a-form) just after the app displays the proposal for four guests.

### Let users edit a proposal

Suppose the user decides to change the guest count to three. Read the new count into `editedGuests`, reject the proposal for four and then create a proposal for three.

```ts id=approval-edit
if (offer.status === 'pending') {
  const discarded = await updateBooking({ actionId: offer.actionId, action: 'reject', context, storage })
  if (discarded.status !== 'rejected') {
    throw new Error('Restore the original thread')
  }
  offer = await updateBooking({ guests: editedGuests }, { context, storage })
  if (!offer.threadId) {
    throw new Error('Missing thread ID')
  }
}
```

Once the new proposal is ready, replace the thread ID and proposal ID in the session and show the total for three guests. If you’re unsure whether the original rejection succeeded, check the original thread before sending another request.

### Restore a pending proposal

If the user reloads the page before deciding, pass the thread ID from the session to `updateBooking.restore()`. Check that the user still has permission to change the booking and use the store for that booking.

```ts id=approval-restore
const pendingOffer = await updateBooking.restore(threadId, { context, storage })
if (pendingOffer?.status === 'pending') {
  console.log(pendingOffer.summary, pendingOffer.changes)
}
```

If the status is `pending`, reopen the dialog with the restored proposal’s ID.

### Set the approval window

To keep a quote valid for just five minutes, set `approvalTimeoutMs` when you [create the proposal](#request-approval-in-a-form).

```diff id=approval-timeout
- let offer = await updateBooking({ guests }, { context, storage })
+ let offer = await updateBooking({ guests }, { context, storage, approvalTimeoutMs: 5 * 60 * 1000 })
```

The default approval window is 15 minutes.

## Save changes in a booking service

So far, the tool has updated the guest count and total directly in `booking`. In a real service, another customer might book the last table or a staff member might change the price while the user reviews the proposal.

### Check permissions and terms

Even if the user approves a $220 booking for four, only two seats might be left by the time you save it. Recheck the availability and price from `preview` just before updating the database.

Include every condition that could affect approval in the `revision` returned by `quote()`. In addition to the booking ID, guest counts and prices, this may include availability and fees. In `execute`, lock the booking, availability and pricing rows and check write access and current terms in the same transaction.

If you can no longer seat four, leave the booking unchanged and signal `VersionConflictError`. The app receives `not_executed` and tells the user the booking hasn’t changed.

For a conditional request such as “Cancel only if I get a full refund,” verify that the condition holds both when preparing the proposal and just before saving.

### Prevent duplicate writes

Even if the user selects Approve twice, the same proposal must update the booking at most once. The SDK [checks the thread version](storage.md#prevent-conflicting-updates) so only one request can run `execute`.

The booking service must also enforce one update per proposal. In PostgreSQL, for example, add a unique constraint on the pair of columns `scope_id` (authorization scope) and `action_id` (proposal ID). Insert the pair at the start of the transaction that updates the booking.

```sql
INSERT INTO booking_changes (scope_id, action_id, booking_id)
VALUES ($1, $2, $3)
ON CONFLICT (scope_id, action_id) DO NOTHING
RETURNING action_id;
```

The first insert returns the proposal ID, so you can proceed with the update. If the pair already exists, the insert returns no rows. Check the result of the original operation and finish without updating the booking again.

### Save a receipt

The booking service records which proposal led to a change, which booking it affected and what changed. This record of the outcome is a receipt.

<!-- text=approval-receipt -->
In the object returned by `execute`, set `text` to the confirmation message and `status` to `completed`. Include both properties in the output schema. Keep private details out of the confirmation.

For changes tracked in a thread, keep `text` within 4,096 UTF-8 bytes (4 KiB). If it is blank or exceeds that limit, the SDK replaces the entire confirmation with “Action completed.” in both the reply and the saved thread. The write remains complete.

In this example, record the change from two to four guests and the final total of $220 in the row you just inserted. Commit the booking update and receipt together. If anything fails, the transaction can roll back both writes, including the proposal ID.

| Store | What it holds |
| --- | --- |
| SDK storage through `ThreadStorage` | Conversation history, pending proposals, agent execution state and results |
| Booking service database | Confirmed guest count and price, plus the receipt for each proposal ID |

The SDK [saves the thread](storage.md#save-even-when-there-are-no-new-messages) in a separate transaction from the one the booking service uses to save the booking and receipt.

## Recover when no response arrives after approval

Suppose the connection drops just after the user selects Approve. The booking may already have changed even if no confirmation appears.

In a form, check the original operation using the thread ID saved before opening the dialog. Do this before resending any change.

```ts id=approval-recover
const saved = await updateBooking.restore(threadId, { context, storage })
console.log(saved?.status)
```

In chat, use [`agent.restore()`](agent.md#retrieve-a-conversation). For MCP, [include the original server version](#request-approval-again-when-the-terms-change) when calling `updateBooking.restore()`.

| Restored status | Meaning |
| --- | --- |
| `pending` | The latest proposal awaits the user’s decision |
| `executed` | The booking change is confirmed |
| `rejected` | The user rejected the proposal |
| `not_executed` | The booking was confirmed unchanged |
| `outcome_unknown` | It’s unclear whether the booking changed |

<!-- text=approval-expiry -->
After a proposal expires, `updateBooking.restore()` may return `null`. If the outcome is unclear, [check the original operation](#check-an-operation-with-an-unknown-outcome).

### Display a confirmed change

Check that the restored proposal ID matches the one submitted. Show the confirmed guest count and price from the booking service’s receipt. If you can’t read the latest booking details, retry only the read.

### Check an operation with an unknown outcome

If the server stops right after the booking service commits the change, the SDK may never save the result. The thread then records only that execution started, and restoring it returns `outcome_unknown`.

Compare the restored `actionId` with the proposal ID saved before opening the dialog. Use that ID to look up the receipt in the booking service. If it isn’t there yet, the operation may still be in progress. Wait until you can [verify the original outcome](../reference/errors.md#when-the-outcome-is-unknown) before resending the change.

## Summary

<!-- text=approval-summary -->
With `preview` and `execute` defined on `updateBooking`, forms, AI chat and MCP all use the same pricing logic and check the same approved terms.

[Storage](storage.md) preserves the proposal and execution state. Even after closing the app, users can return to review the latest terms and decide before the proposal expires.

In a booking service, recheck the approved terms just before saving and allow only one update per proposal ID. If a response goes missing, use that ID to look up the receipt before deciding what to do next.

- [Preview fields and approval parameters](../reference/typescript-approval.md)
