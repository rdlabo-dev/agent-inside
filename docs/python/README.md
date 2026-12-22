# Tool · Python

Call a read tool directly, let an [agent](agent.md) call it or expose it over [MCP](mcp.md). The wheel supports standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 and Windows x86-64.

```sh
python -m pip install agent-inside==0.3.0
```

## Read

Save this code as `lookup.py` and run `python lookup.py`. No model or credentials are required.

<!-- quickstart -->

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

times = tables(4)
print(", ".join(times))  # 19:00, 20:00
```

## Context and permissions

Set `enabled` explicitly for MCP. Reserve `enabled=True` for public data. For a private `booking` tool, use `enabled=lambda ctx: ctx.allowed` and pass the signed-in caller’s context separately.

```python
booking(context=context)
```

Derive context from the authenticated request. Limit its service clients to authorized operations and recheck access at execution. See the [private booking example](../../test/tools.py).

## Schemas

The parameter annotations define the inputs. A keyword-only `context` stays out of model arguments. The return annotation defines the public result. Use a [TypedDict](../../test/tools.py) to expose selected fields and exclude private notes.

## Actions

A change requires human approval. Use `preview` for confirmation only or `preview_in_chat` to share a read-only estimate in chat. Check the approved revision at commit and supply `reconcile` to resolve uncertain writes by action ID.

[Approval and recovery](drafts.md) · [Python reference](../api/python.md#tool)
