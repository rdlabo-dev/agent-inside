# Draft a change in an existing form

A guest asks to add two seats to a booking for two. Give a model the visible count and reuse the action's input schema for the reply. The drafting agent has no tools. The separate form handler has no model, so saving an edit cannot trigger another generation. Show the validated draft of four in the form. The guest edits it to three and chooses **Review**.

Reuse an input schema only when validation preserves the editable values. If a schema transforms an input (for example, adding a host to a guest count), use a separate plain form schema for the draft. Apply the transformation once, when proposing the edited input.

### TypeScript

```ts
const draft = await createAgent({ model }).run('Add two guests', {
  ephemeral: { guests: 2 }, output: bookingTools.update.inputSchema,
})
if (draft.output) form.fill(draft.output)

// On Review, with the edited form values
const actions = createAgent({ tools: bookingTools, storage, version: '1' })
const offer = await actions.run({ name: 'update', args: form.values() }, { context })
```

### Python

```python
draft = await Agent(model).run(
    "Add two guests", ephemeral={"guests": 2}, output=update.inputs
)
if draft.output is not None:
    form.fill(draft.output.model_dump())

# On Review, with the edited form values
actions = Agent(tools=booking_tools, storage=storage, version="1")
offer = await actions.run({"name": "update", "args": form.values()}, context=context)
```

The host selects the action and supplies the authenticated guest's booking context and [scoped store](../BUILD.md#what-the-host-guarantees). Running a named action starts a fresh thread. Reopen it with the returned thread ID to restore or resume the offer. Show its preview of three guests and the new price. No model runs during approval. Only resume after an explicit decision on that preview.

Run the [TypeScript](../test/direct.mjs) and [Python](../test/direct.py) examples with `./check.sh`. Both reopen the saved thread, restore the offer and verify that approval writes three guests exactly once.

## Edit an offer and refresh the screen

An app can keep the form editable while the store loads. A direct action captures its arguments when the SDK starts processing the call. In Python, await the call or schedule the coroutine before continuing. Use a fresh authorized context for each operation.

If the user explicitly chooses to discard the current offer and edit it, decline that offer first. A new chat message alone is ambiguous. Keep the original offer pending until the user makes a decision.

```ts
const discarded = await thread.resume(
  { actionId: offer.actionId, approved: false },
  { context },
)
if (discarded.actionStatus === 'declined') {
  const next = await thread.run('Change it to three guests instead.', { context })
  // Present the new preview and wait for a separate decision.
}
```

### Keep the operation notice separate from chat

Build the notice from the SDK result, outside the model's answer. Clear any previous notice when starting another request. Use `finishReason` (Python `finish_reason`) for the turn and `actionStatus` (`action_status`) for the write. A turn may finish normally after a lookup or a refusal.

| SDK result | Host display |
| --- | --- |
| `actionStatus` is `completed` | Confirm the change and refresh the record |
| `declined` or `not_executed` | Tell the user the change was not made |
| `finishReason` is `outcome_unknown` | Show that confirmation is pending and restore the original thread |
| An interrupt | Display the preview and ask for a decision |
| Anything else | Leave the success indicator off |

Only a confirmed action should trigger a success indicator. After a decision or recovery, refresh the view through the same authorized read the assistant uses.

```ts
if (result.actionStatus === 'completed') {
  showNotice('Reservation updated.')
  const current = await bookingTools.booking({}, { context })
  renderBooking(current)
}
```

```python
if result.action_status == "completed":
    show_notice("Reservation updated.")
    render_booking(booking(context=context))
```

Generated text and draft fields cannot prove that a write occurred. This includes prior messages that look like confirmations. Use history to understand references such as “that time”, then check current facts with the authorized service. If the refresh fails, retry the read. Never repeat the write to refresh the screen.

Keep the authenticated record in the host context. Scope the thread store to the owner and record, even when two records have identical labels and permissions. Use a revision bound to the target and check it atomically at commit. A screen switch must never retarget an existing approval. For an order, refresh outstanding orders. Inventory changes when goods arrive.

See the [application journeys](../test/app-journeys.mjs) for full examples with synthetic records.
