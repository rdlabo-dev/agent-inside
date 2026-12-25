# One tool, three ways to use it

Your booking service checks opening hours, party size, and existing bookings to find available tables. How can chat and MCP follow the same rules?

## What you can share

Define what the `tables` tool looks up, which guest counts it accepts, and what it returns. For a party of four, the booking service applies the same rules to find seats for four regardless of who calls the tool.

## Who supplies the arguments?

```mermaid
flowchart TD
    UI["App code"] -->|Direct call| T["tables"]
    Chat["Chat model"] -->|Proposed call| H["Agent harness"]
    H -->|Reviewed call| T
    Client["MCP client"] -->|Tool call| S["MCP server"]
    S --> T
    T --> V["Booking service"]
```

| Caller | How it supplies `guests` | When the lookup runs |
| --- | --- | --- |
| App | Code passes the guest count from a form | When the code calls `tables` |
| In-app chat | The model extracts `4` from “Can you seat four tonight?” | When the [harness](agent-loop.md) accepts the proposed call |
| MCP | The client sends `{"guests": 4}` | When the server receives an authorized tool call |

## When a tool makes changes

Suppose changing a booking from two to four guests raises the total from $100 to $200. Every interface can use the same logic to calculate the new price and update the booking on the approved terms.

A form can show the proposal on a confirmation screen. Chat can show it in the conversation. With MCP, the host asks the user. Define the approval requirement on the tool once and the booking stays unchanged until the user decides, whichever interface they use.

## What the app handles

For personal bookings, the app identifies the caller and checks whether they can access the requested booking. The tool controls which fields to return. The app also hosts and [protects](../README.md#mcp) the MCP endpoint.

- [TypeScript tools](../typescript/tools.md)
- [Python tools](../python/tools.md)
