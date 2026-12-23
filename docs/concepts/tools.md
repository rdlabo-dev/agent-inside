# One Tool, Three Ways

Your reservation service already accounts for opening hours, party size and existing bookings. How can chat and MCP use those same rules?

## Give the operation a name

A `tables` tool describes the lookup, validates the guest count and returns available times. For a party of four, its handler calls `venue.findTables(4)` in TypeScript or `venue.find_tables(4)` in Python. Your service still decides which tables are free.

## Who supplies the arguments?

```mermaid
flowchart TD
    UI["App code"] -->|Direct call| T["tables"]
    Chat["Chat model"] -->|Proposed call| H["Agent harness"]
    H -->|Reviewed call| T
    Client["MCP client"] -->|Tool call| S["MCP server"]
    S --> T
    T --> V["Reservation service"]
```

| Caller | Who supplies `guests`? | When does the lookup run? |
| --- | --- | --- |
| App | Your code passes the party size from a form. | When your code calls `tables`. |
| In-app chat | The model infers `4` from “A table for four?” | When the [harness](agent-loop.md) accepts the proposed call. |
| MCP | The client sends `{"guests": 4}`. | When the server receives an authorized tool call. |

## What about changes?

Your app defines the booking action once and reuses it in forms, chat and MCP.
The examples call it [`updateBooking`](../typescript/approval.md#define-an-action) in TypeScript and [`update_booking`](../python/approval.md#define-an-action) in Python.
An action with a preview asks for approval by default, including when called as a function.

For [thread approval](../guides/approval.md), call the same function with the edited values and then with the guest’s decision. A form needs no model.

## What stays in your app?

Change the seating rules once in the service. All three callers get the new availability.

For a private booking, your app identifies the caller and supplies a service scoped to that booking. The tool controls which fields it returns. Your app still mounts and [protects the MCP endpoint](../guides/authorization.md).

[Tool API for TypeScript](../typescript/README.md) · [Tool API for Python](../python/README.md)
