# Implementing approval · Python

Use a thread when you want the SDK to pause for approval and recheck the offer. A form can call the same action you register for chat and MCP.

Actions request approval by default. Pass scoped `storage` to the function or agent. Only set `preview=False` in trusted host code when the app authorizes immediate execution.

[Run the complete booking example](../../examples/python/booking.py) with `python booking.py` after the [Quick Start setup](README.md). Type `Approve` or `Reject` to see the write count. The example holds one guest’s booking in memory for a single sequential session.

## Define an action

Return these fields from the preview. The serialized offer must fit in 16 KiB.

| Property | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `revision` | string | Yes | — | Nonblank private version covering every material term. Check it again at commit. |
| `summary` | string | Yes | — | Nonblank description of the proposed change. |
| `changes` | Object | Yes | — | Nonempty public fields showing the effects. |
| `warnings` | List of strings | No | None | Show each warning before asking for a decision. |

In `booking.py`, use the SDK’s `@tool` decorator on your own function. This booking accepts one to four guests. Here `context` is your authenticated booking service. `context.quote(4)` calculates the change without saving it. Keep `revision` private and show the guest the summary and changes.

```json
{
  "revision": "1",
  "summary": "Change tonight's booking?",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "totalJPY": { "before": 10000, "after": 20000 }
  }
}
```

```python
from typing import Annotated, Literal, TypedDict
from pydantic import Field
from agent_inside import tool

type Guests = Annotated[int, Field(ge=1, le=4)]

class Receipt(TypedDict):
    status: Literal["completed"]
    text: str

def preview(guests: Guests, *, context):
    return context.quote(guests)

@tool(id="booking.update", enabled=lambda booking: booking.can_change, preview=preview)
def update_booking(guests: Guests, *, context, revision, action_id) -> Receipt:
    """Change the number of guests on my booking"""
    return context.change(guests, revision, action_id)
```

In this example you define `update_booking`. The SDK adds `update_booking.restore()` to read a saved offer or receipt. The tool ID `booking.update` stays fixed. Keep existing registration names when reopening saved threads. Each thread offer gets its own `action_id` and carries the approved `revision`.

If `revision` or `action_id` has no default, `preview=False` raises `TypeError` before execution.
For agent and MCP actions, declare `context`, `revision` and `action_id` as keyword-only parameters. Map any business field named `action_id` to a distinct tool argument.

At commit, `context.change` must check access, party size and the approved revision and save at most once per action ID, all atomically.

## Thread storage

For local examples and tests, create a store once per authorized guest and booking.

```python
from agent_inside import memory_storage

storage = memory_storage()
```

Reuse the same instance for follow-ups, decisions and recovery. Each call to `memory_storage()` starts empty. The store keeps snapshots in memory for its lifetime and serializes calls per thread within one Python event loop. Restarting the process loses the data.

### Key-value storage

Pass an async client such as `redis.asyncio.Redis` or `aiomcache.Client`. Your app's `with_lock(key)` returns an async context manager that holds an exclusive lock shared by all workers. It receives the key as a string.

```python
from agent_inside import key_value_storage
from booking_store import redis, with_lock

storage = key_value_storage(redis, with_lock=with_lock)
```

The SDK encodes keys and snapshot strings as UTF-8 bytes for the client. Awaiting `get` returns bytes, text or `None` for a miss. Each `set` must atomically replace the snapshot and return `True`, `"OK"` or `b"OK"` when awaited.

Scope the store and lock to the authenticated owner and resource. Hold the lock through the final save. For reliable approval recovery, use durable storage without eviction and keep receipts in the app. Memcached can evict a pending offer or claim. Use it only for disposable conversations. Check Redis persistence and eviction settings before relying on it for recovery.

### Custom storage

Implement `ThreadStorage` for other backends. Your app selects the authenticated owner and resource before any lookup, including in the MCP storage factory. A thread ID alone grants no access. The SDK handles JSON conversion. Store the string unchanged.

| Method | Returns | Responsibility |
| --- | --- | --- |
| `with_lock(thread_id)` | Async context manager | Serialize work for this thread across workers. |
| `await load(thread_id)` | `str` or `None` | Read the saved snapshot or indicate a new thread. |
| `await save(thread_id, data)` | `None` | Commit the snapshot string before returning. |

The SDK passes the same storage key to all three methods. The default is `agent-inside:<threadId>`. Set the optional `prefix` on your storage object to `"restaurant"` for `restaurant:<threadId>` or use `prefix = ""` for raw IDs. The public thread and action IDs stay unchanged. A prefix does not authorize access.

When upgrading a store keyed by raw IDs, use `prefix = ""` or migrate the keys before switching workers. There is no fallback lookup. Keep every worker on the same prefix so they lock the same row.

Here `db` is your app's database adapter, scoped to the guest and booking. Its lock yields a connection. A `ContextVar` keeps the connection local to the task so concurrent threads can share the adapter safely.

```python
from contextlib import asynccontextmanager
from contextvars import ContextVar
from agent_inside import ThreadStorage
from database import db

connection = ContextVar("connection")

class BookingStorage:
    @asynccontextmanager
    async def with_lock(self, thread_id):
        async with db.thread_lock(thread_id) as conn:
            token = connection.set(conn)
            try:
                yield
            finally:
                connection.reset(token)

    async def load(self, thread_id):
        return await connection.get().read_snapshot(thread_id)

    async def save(self, thread_id, data):
        await connection.get().commit_snapshot(thread_id, data)

storage: ThreadStorage = BookingStorage()
```

Hold the lock from the initial read through the final save for each call. Release it while the guest decides. Commit each save independently so the claim is durable before the action runs. A single transaction around the whole lock would delay that commit.

### Migrating a Python storage adapter

Replace the old `storage(thread_id)` context manager with an object implementing the three methods above. Move locking to `with_lock`, yield without a row and pass the thread ID to `load` and `save`. Remove `json.loads` on read and `json.dumps` on write. Existing JSON text rows can stay in place. For MCP, keep the caller-scoped factory and return the new object from it.

Set `version` to identify the stored contract. Change it when saved operations take on a different meaning.

## Call an action as a function

Pass raw JSON values using Python parameter names. For a nested Pydantic model, pass the original dictionary so each preview validates the same input once. Use unique string validation aliases. The wrapper reserves `action`, `action_id`, `storage`, `version`, `preview` and `approval_timeout_ms` for host options. It also rejects the former parameters `approve`, `reject`, `hash` and `expected_version`. Use a field alias for a matching wire name. Pass the decision back to the same function with fresh authenticated context and storage scoped to the same guest.

```python
from booking import update_booking

result = await update_booking(4, context=context, storage=storage)
```

The next step belongs to your app. The local `booking_ui` module displays the offer and waits for the guest. Return `True` for **Approve**, `False` for **Reject**, or `None` if the guest closes the dialog. Keep the [thread and action IDs](../guides/recovery.md) in the authorized session. This example stays in one session. Across requests, rebuild `context` and `storage` for each decision.

```python
from booking_ui import confirm_booking_change

while result.status == "pending":
    approved = await confirm_booking_change(result)
    if not isinstance(approved, bool):
        break
    result = await update_booking(
        action_id=result.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
```

If the price changes, show the new terms and collect a new decision. The function uses its tool ID as the default contract version. If you set `version`, pass the same value on review, decision and `update_booking.restore`.

## Request approval from a form

Use the [booking action](#define-an-action) with the guest count from your own form (`guests`). On **Review**, pass only the edited business fields. Build decision options in the authenticated host after an explicit choice. Never forward a request body or model output as options. The action ID identifies an offer and grants no authority.

```python
offer = await update_booking(guests, context=context, storage=storage)
if not offer.thread_id:
    raise ValueError("Missing thread")
```

Save the thread ID and displayed action ID in the authorized session. Use the [function above](#call-an-action-as-a-function) for decisions. The built-in chat handler accepts chat requests. A form can use its own route without a model.

### Set the approval window

Offers expire after **15 minutes** by default. For a five-minute window, pass `approval_timeout_ms=5 * 60 * 1000`
alongside `context` in `update_booking`, `agent.run` or the host's `handle` options. Use a positive whole number of milliseconds.
Set the window on the proposal. A decision cannot change it.
The clock starts when the offer is issued. Restoring it keeps its deadline. If the terms change, the new offer gets
the same duration and requires a new decision. The next run uses the default unless you set it again.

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

If the decline fails or its outcome is unclear, stop and restore the original thread. After a new proposal, replace the saved thread ID in the authorized session and show the new offer. [Send the new decision to the same function](#call-an-action-as-a-function).

<a id="from-a-question-to-a-confirmed-change"></a>

## Request approval from chat

For “What would four cost?”, register a [price lookup](../../test/booking.py) alongside the action. The model can request the price without creating an offer. Only the person deciding sees the approval preview.

Inside your async function, use the open model client and the authorized booking context.

```python
from agent_inside import Agent
from booking import update_booking

agent = Agent(model, tools=[update_booking], version="booking-v1")
initial = await agent.run("Change my booking to four.", context=context, storage=storage)
```

## Request approval over MCP

[Collect the decision in the authenticated host](mcp.md#approve-a-change-in-the-host). Reuse the tools, storage and contract version. Save the thread and action IDs before asking the guest so the app can restore a changed offer or a lost reply.

## Confirm or decline

Continue the [chat example](#request-approval-from-chat) with its first result, `initial`. Your UI supplies `confirm_booking_change`. It saves the thread ID and displayed `action_id` for [recovery](../guides/recovery.md), shows the target, changes, warnings and expiry, and waits for an explicit yes or no. Return `True` to approve or `False` to reject. Any other value, including `None` when the guest closes the dialog, leaves the offer pending.

This example runs in one authenticated session. Across requests, rebuild the guest’s context and scoped storage for each decision.

```python
from booking_ui import confirm_booking_change

result = initial
while result.status == "pending":
    approved = await confirm_booking_change(result)
    if not isinstance(approved, bool):
        break
    result = await agent.run(
        action_id=result.action_id, action="approve" if approved else "reject",
        context=context, storage=storage,
    )
```

If the price changes, the next preview has a new action ID. Never reuse the previous decision. Only `result.status == "executed"` confirms a saved change.

## Recover an uncertain write

After a disconnect, verify the guest and booking again and use fresh context. Use `update_booking.restore` for a form or `agent.restore` for chat. Restore the saved thread before considering a retry.

```python
pending = await agent.restore(saved_thread_id, context=context, storage=storage)
```

If a preview is still pending, use the same decision loop with the restored result. For `outcome_unknown`, [check the original receipt](../guides/recovery.md#verify-the-receipt) before offering another change.

## Keep the operation notice separate from chat

When `result.status` is `executed`, show a confirmation in your UI and reload the booking from your service. If refreshing fails, retry only the read.

## Draft a change in an existing form

Here `form` is your app’s booking form. The user can edit a suggested value before asking for a preview. A model with no tools fills the form. The form calls the function directly with the edited values.

Reuse the input schema only if validation preserves the editable values. Otherwise use a plain form schema and apply the transformation once, at proposal time.

```python
from agent_inside import Agent
from booking import update_booking

async def fill_draft(model, form):
    draft = await Agent(model).run(
        "Add two guests", ephemeral={"guests": 2}, output=update_booking.inputs
    )
    if isinstance(draft.output, update_booking.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form)
```

## Further reading

[Storage and commit guarantees](../guides/approval.md#what-the-host-guarantees) · [Recovery](../guides/recovery.md)

[Pricing](../../test/booking.py) · [SQLite storage](../../test/worker.py) · [Form approval](../../test/direct.py) · [Restart tests](../../test/journey.py)
