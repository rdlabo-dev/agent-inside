# Draft a change in an existing form

A guest asks to add two seats to a booking for two. Give a model the visible count and reuse the action's input schema for the reply. The drafting agent has no tools. Show the validated draft of four in the form. The guest edits it to three and chooses **Review**.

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
