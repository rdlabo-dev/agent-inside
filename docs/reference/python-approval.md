# Approval API reference · Python

## Preview fields

Return these fields from the preview. The serialized offer must fit in 16 KiB.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

### Show the guest what will change

`context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](#preview-fields).

```json
{
  "revision": "1",
  "summary": "Change tonight's booking?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### Check the approved terms when saving

In this example you define `update_booking`. The SDK adds `update_booking.restore()` to read a saved offer or receipt. The tool ID `booking.update` stays fixed. Keep existing registration names when reopening saved threads. Each thread offer gets its own `action_id` and carries the approved `revision`.

If `revision` or `action_id` has no default, `preview=False` raises `TypeError` before execution.
For agent and MCP actions, declare `context`, `revision` and `action_id` as keyword-only parameters. Map any business field named `action_id` to a distinct tool argument.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically. If the revision changes at commit and the service confirms it wrote nothing, the handler can return `{"status": "version_conflict"}`. The SDK reports `not_executed` to the caller.

Keep the same contract version for the initial call, the decision and restore. Direct calls default to the tool ID.

## Decision and recovery options

Pass raw JSON values using Python parameter names. For a nested Pydantic model, pass the original dictionary so each preview validates the same input once. Use unique string validation aliases. The wrapper reserves `action`, `action_id`, `storage`, `version`, `preview` and `approval_timeout_ms` for host options. It also rejects the former parameters `approve`, `reject`, `hash` and `expected_version`. Use a field alias for a matching wire name.

Use the [direct call options](../reference/python-tools.md#direct-call-options) for functions and forms. For chat, see [decision arguments](../python/agent.md#decisions) and [result fields](../python/agent.md#result). For MCP, see [host approval](../python/mcp.md#approve-a-change-in-the-host).

## Set the approval window

Offers expire after 15 minutes by default. For a five-minute window, pass `approval_timeout_ms=5 * 60 * 1000`
alongside `context` in `update_booking`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

## Editing a form

Use the [form handler](../python/approval.md#request-approval-from-a-form) as the starting point.

### Edit an offer

When the guest edits the count, read `edited_guests` from your form. Decline the displayed action ID before proposing the new count. A chat message alone leaves the offer pending. Use fresh context for each operation. The SDK captures the edited arguments when processing starts. Await or schedule the coroutine before further edits.

```python
if offer.status == "pending":
    discarded = await update_booking(action_id=offer.action_id, action="reject", context=context, storage=storage)
    if discarded.status != "rejected":
        raise RuntimeError("Restore the original thread")
    offer = await update_booking(edited_guests, context=context, storage=storage)
    if not offer.thread_id:
        raise ValueError("Missing thread")
```

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. Use its ID for the next decision.

### Draft a change in an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```python
from agent_inside import Agent
from booking import update_booking

async def fill_draft(model, form, storage):
    draft = await Agent(model).run(
        "Add two guests", storage=storage, ephemeral={"guests": 2}, output=update_booking.inputs
    )
    if isinstance(draft.output, update_booking.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form, storage)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../examples/storage/sqlite_store.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
