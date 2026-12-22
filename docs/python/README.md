# Python SDK

Standard CPython 3.12+ on Linux (glibc 2.17+, x86-64 or arm64), macOS arm64 or Windows x86-64. [API reference](../api/python.md) · [Core](../core.md) · [Schemas](../guides/context.md#schemas)

```sh
python -m pip install agent-inside==0.3.0
```

## Tool

A public read can run without a model. Run with `python lookup.py`.

```python
from agent_inside import tool

@tool(enabled=True)
def tables(guests: int) -> list[str]:
    """Find tables tonight"""
    if guests < 1:
        raise ValueError("Expected a positive guest count")
    return ["19:00", "20:00"] if guests <= 4 else ["20:00"]

print(tables(4))
```

Four guests get **19:00** and **20:00**. Five get **20:00** only.

## Agent

Supply a configured [model](models.md) and a list of tools, such as `[tables]`. Call `run` in an async handler.

```python
from agent_inside import Agent

agent = Agent(model, tools=tools)
result = await agent.run("Which times are available for four?")
if result.finish_reason == "completed":
    print(result.text)
```

[Thread](../core.md#thread) · [HTTP](../guides/http.md) · [Drafts and approval](drafts.md)

## MCP Server

`python -m pip install "agent-inside[mcp]==0.3.0"`

```python
from agent_inside.mcp import create_mcp_server

app = create_mcp_server("restaurant", version="1", tools=tools, allowed_hosts=["example.org"])
```

Replace `example.org` with your host and mount `app` as an ASGI app. Supply enabled tools from your app. [Authenticate requests](mcp.md) before serving the endpoint. No model is required.
