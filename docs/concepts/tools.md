# Tools

A dinner price lookup takes a guest count and returns the total in yen. Define that contract once. Your app calls the function directly, a chat model proposes its arguments, and an MCP client can call it when you explicitly enable access.

## Decide what to expose

- **Inputs** describe what the caller supplies. Keep identity, permissions and private service clients in host context.
- **Outputs** describe the public result. A model can use the field descriptions to choose a tool. Exclude private notes and validate what leaves the service.
- **Access** depends on the authenticated caller and resource. Recheck it at execution, even if the tool was visible earlier. Reserve unconditional access for public data.

## Separate a quote from a change

“What would four guests cost?” asks for a read. A preview can calculate that estimate without changing the reservation. “Change my booking to four” asks for a proposal. The guest still needs to [approve the terms](approval.md) before the service writes.

The [agent loop](agent-loop.md) reviews proposals in chat. Direct reads and MCP calls do not require a chat model.

[Developer guide](../README.md)
