# Approval API reference (Python)

## Preview fields

Return these fields from the preview. Keep the serialized proposal within 16 KiB.

| Field | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

### Show the changes to the user

`context.quote(4)` calculates the change without saving it. Keep `revision` private. Show the guest the summary, changes and any warnings. Here `total` is in dollars. See [all preview fields](#preview-fields).

```json
{
  "revision": "B42:2:100:4:200",
  "summary": "Change booking B42 for tonight?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### Verify the approved terms at commit

When you define `update_booking`, the SDK adds `update_booking.restore()` to read a saved proposal or receipt. Keep the tool ID `booking.update` fixed and retain registration names when reopening saved threads. Each proposal in a thread has a unique `action_id` and carries the approved `revision`.

If `revision` or `action_id` has no default, `preview=False` raises `TypeError` before execution.
For agent and MCP actions, declare both `revision` and `action_id` or omit both. Keep these parameters and `context` keyword-only when used. Map any business field named `action_id` to a distinct tool argument.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically. If the revision changes at commit and the service confirms it wrote nothing, the handler can raise `VersionConflictError`. The SDK reports `not_executed` to the caller.

Use the same contract version for the initial request, the decision and restore. Direct calls default to the tool ID.

## Decision and recovery options

Pass raw JSON values using Python parameter names. For nested Pydantic models, pass the original dictionary so each preview validates the same input once. Use unique strings for validation aliases. The wrapper reserves `action`, `action_id`, `storage`, `version`, `preview` and `approval_timeout_ms` for the host. Use a field alias if a wire name conflicts.

For functions and forms, use the [direct call options](python-tools.md#direct-call-options). For chat, see [decision arguments](python-agent.md#approve-or-reject-a-proposal) and [result fields](python-agent.md#result). For MCP, see [host approval](../examples/python-mcp.md#approve-changes-in-the-host).

## Set the approval window

Proposals expire after 15 minutes by default. For a five-minute window, pass `approval_timeout_ms=5 * 60 * 1000` alongside `context` to `update_booking`, `agent.run` or the host’s `handle` options. Specify a positive integer in milliseconds.
Set the duration when creating the proposal. It cannot change at decision time.
The window starts when the SDK issues the proposal. Restoring it preserves the original expiry. If the terms change, the new proposal gets a fresh window of the same length and requires another decision. A new request uses the default unless you specify a duration again.

## Edit a form

Start with the [form handler](../python/approval.md#request-approval-in-a-form).

[Replace a pending proposal](../python/approval.md#let-users-edit-a-proposal)

### Create a proposal from an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation leaves editable values unchanged. Otherwise, use a simple form schema and transform the values once when creating the proposal.

```python
from agent_inside import Agent
from booking import update_booking

async def fill_draft(model, form, storage):
    draft = await Agent(model).run(
        "Add two more guests", storage=storage, ephemeral={"guests": 2}, output=update_booking.inputs
    )
    if isinstance(draft.output, update_booking.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form, storage)
```

## Related resources

- [Storage and commit guarantees](../python/approval.md#save-changes-in-a-booking-service)
- [Recovery](../python/approval.md#recover-when-no-response-arrives-after-approval)

- [Price calculation](../../test/booking.py)
- [SQLite storage](../../examples/storage/sqlite_store.py)
- [Form approval](../../test/direct.py)
- [Restart tests](../../test/journey.py)
