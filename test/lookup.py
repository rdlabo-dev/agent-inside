"""Use one public lookup in the app, through chat and over local MCP."""

import asyncio
import json

from agent_inside import Agent
from agent_inside.mcp import register_tools
from mcp import Client
from mcp.server import Server
from tools import tables

args = {"guests": 4}


class Model:
    """Script the model while keeping the actual tool result."""

    def generate(self, question, *, history, **options):
        if history:
            return {"text": json.dumps(history[-1]["result"])}
        return {"calls": [{"name": "tables", "args": args}]}

    def review(self, question, proposal, **options):
        return "accept"


async def main():
    tools = [tables]
    app = tables(**args)
    reply = await Agent(Model(), tools=tools).run("A table for four?")
    chat = json.loads(reply.output)

    server = Server("venue", version="1")
    register_tools(server, tools=tools)
    async with Client(server) as client:
        mcp = (await client.call_tool("tables", args)).structured_content
    assert app == chat == mcp
    print({"app": app, "chat": chat, "mcp": mcp})


asyncio.run(main())
