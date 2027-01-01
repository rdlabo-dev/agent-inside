```python id=agent-create-agent
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

client = AsyncOpenAI()
model = create_openai(client)("gpt-4.1")
agent = Agent(model, tools=[tables])
```

<!-- text=agent-async -->
Run examples that use `await` inside your app’s async handler. Close the client with `await client.close()` when you’re done. This guide explains how to configure `Agent`, run the agent, and continue a conversation.

<!-- text=agent-options -->
| Argument | Purpose | In this example |
| --- | --- | --- |
| `model` | Propose tool calls and turn their results into answers | Use the model from `create_openai()` |
| `tools` | Register the tools the agent can call | Register `tables` to check availability |
| `plugins` | [Adjust the next model request](#adjust-the-next-model-request) | Omit for ordinary lookups |
| `limits` | [Limit steps](#limit-steps-per-question) per question | Keep the default of five |
| `router` | [Choose a classifier](#route-questions-by-difficulty) for a three-tier model | Omit it for a single model |
| `version` | Check that the tool contract still matches when resuming a saved operation | Omit it for lookups. Set it for [booking changes](../../docs/python/approval.md#request-approval-in-chat) |
| `logger` | Record model and tool calls | [Enable logging](../../docs/python/agent.md#log-calls-and-token-usage) as needed |

<!-- text=agent-plugin-install -->
With your model, the [booking tool above](#let-the-model-choose-between-tools) and `pairs` below, register the plugin on one agent. Omit `plugins` to compare.

```python id=agent-plugin-register
booking_agent = Agent(model, tools=[get_booking], plugins=[pairs])
```

```python id=agent-plugin
from re import fullmatch

from agent_inside import (
    AgentHooks, AgentPlugin, BeforeGenerateInput, BeforeGenerateOutput, PluginRead, PluginTool,
)


def guest_pairs(ctx: BeforeGenerateInput) -> BeforeGenerateOutput | None:
    target = fullmatch(r"Can every guest on booking (\w+) sit in a pair\?", ctx.question)
    if not target:
        return None

    reads = ctx.get_reads()
    if len(reads) != 1:
        return None
    read = reads[0]
    if read.tool.name != "get_booking" or read.args != {"booking_id": target[1]}:
        return None
    guests = read.result.get("guests") if isinstance(read.result, dict) else None
    if type(guests) is not int or guests < 1:
        return None

    text = "all paired" if guests % 2 == 0 else "one left over"
    return {"notes": [{"read_index": 0, "text": text}]}


pairs = AgentPlugin(id="guest-pairs", hooks=AgentHooks(before_generate=guest_pairs))
sample = PluginRead(
    tool=PluginTool(name="get_booking", description="Look up a booking", input_schema={}),
    args={"booking_id": "B42"},
    result={"guests": 5, "total": 100},
)
reading = BeforeGenerateInput(
    question="Can every guest on booking B42 sit in a pair?",
    step=1,
    answer_only=True,
    tools=(),
    get_reads=lambda: (sample,),
)
if changes := guest_pairs(reading):
    print(changes["notes"][0]["text"])  # one left over
```

```python id=agent-conversation
messages = ["Can you seat four tonight?", "What about six?"]
thread_id: str | None = None

for message in messages:
    reply = await agent.run(message, storage=storage, thread_id=thread_id)
    thread_id = reply.thread_id
    if reply.status == "completed":
        print(reply.output)
```

<!-- text=agent-run-options -->
| Argument to `agent.run()` | Value |
| --- | --- |
| `storage` | The same conversation store for both calls |
| `thread_id` | `None` on the first call, then the thread ID from the first response |

```diff id=agent-progress
-     reply = await agent.run(message, storage=storage, thread_id=thread_id)
+     streamed = agent.stream(message, storage=storage, thread_id=thread_id)
+     draft = ""
+     async for event in streamed.stream:
+         if event["type"] == "progress":
+             print(message, event["stage"], event.get("description", ""))
+             continue
+         draft = "" if event["type"] == "reset" else draft + event["text"]
+         print(draft)
+     reply = await streamed.result
```

<!-- text=agent-stream-close -->
If you break out of `async for`, call `await streamed.close()`. It discards unread events, cancels any unfinished turn and waits for cleanup. You can still await `streamed.result` if the turn already finished.

```python id=agent-restore
if thread_id:
    saved = await agent.restore(thread_id, storage=storage)
    for message in saved.history:
        speaker = "User" if message["role"] == "user" else "Agent"
        print(speaker, message["content"])
```

```python id=agent-get-booking
from dataclasses import dataclass
from typing import Annotated, Literal, TypedDict

from pydantic import Field

@dataclass
class Context:
    user_id: str
    permission: Literal["none", "readonly", "readwrite"]

context: Context = Context("U1", "readonly")

class Booking(TypedDict):
    guests: Annotated[int, Field(description="Party size")]
    total: Annotated[int, Field(description="Total in USD")]

@tool(enabled=lambda context: context.permission in ("readonly", "readwrite"))
def get_booking(booking_id: str, *, context: Context) -> Booking:
    """Look up the guest count and total in dollars by booking ID"""
    if context.user_id != "U1" or booking_id != "B42":
        raise ValueError("Booking not found")
    return {"guests": 2, "total": 100}
```

```python id=agent-booking-agent
booking_agent = Agent(model, tools=[tables, get_booking])
booking_reply = await booking_agent.run("How many guests are on booking B42?", context=context, storage=storage)
if booking_reply.status == "completed":
    print(booking_reply.output)
```

<!-- text=agent-hints -->
| Argument | Purpose | Booking screen example |
| --- | --- | --- |
| [`context`](../../docs/python/tools.md#2-pass-app-data-through-context) | Give the tool values the app has decided | Check availability for exactly four guests |
| `instructions` | Tell the model how to make a decision | Use the selected party size as the starting point for changes |
| [`time_zone`](../reference/context.md#local-time) | Give the model the local date, time and weekday | Interpret “tomorrow” in the venue’s time zone |
| `ephemeral` | Give the model information for this question | Use the current selection of four to interpret “What if two more join us?” |

```python id=agent-instructions
instructions = (
    "Use the party size selected on the booking screen as the starting point for changes. "
    "If the party size is unclear, ask the user."
)
answer = await agent.run("What time can you seat us tonight?", storage=storage, instructions=instructions)
if answer.status == "completed":
    print(answer.output)
```

```python id=agent-ephemeral
selected = await agent.run(
    "What time can you seat us tonight if two more join us?",
    storage=storage, instructions=instructions, ephemeral={"guests": 4},
)
if selected.status == "completed":
    print(selected.output)
```

<!-- text=agent-attachment-data -->
Both `photo_bytes` and `menu_pdf` contain raw file data as Python `bytes`.

```python id=agent-attachments
from agent_inside import Attachment

files: list[Attachment] = [
    {"media_type": "image/jpeg", "data": photo_bytes},
    {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
]
match = await agent.run("Which menu item matches the photo?", storage=storage, files=files)
if match.status == "completed":
    print(match.output)
```

```python id=agent-structured-output
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run(
    "Which menu item matches the photo? Return null for the name if none match.",
    files=files, output=MenuMatch, storage=storage,
)
if dish.status == "completed" and isinstance(dish.output, MenuMatch):
    print(dish.output.dish_name or "No match")
```

```python id=agent-provider
from google import genai
from agent_inside.providers import create_google

google_client = genai.Client().aio
gemini = create_google(google_client)("gemini-2.5-flash")
alternate = Agent(gemini, tools=[tables])
answer = await alternate.run("Can you seat four tonight?", storage=storage)
```

```python id=agent-routing
openai = create_openai(client)
routed = Agent({
    "routine": openai("gpt-4.1-nano"),
    "reasoning": openai("gpt-4.1-mini"),
    "advanced": openai("gpt-4.1"),
}, router=gemini, tools=[tables, get_booking])

await routed.run(
    "When can you seat us tonight if two more join booking B42?",
    context=context, storage=storage,
)
await google_client.aclose()
```

<!-- text=agent-logging -->
Pass a logger to `Agent` through `logger`. Set its level to `DEBUG` to capture a `generate` event for each generation as well as the summary for the entire turn.

```python id=agent-logger
import logging

logging.basicConfig()
logger = logging.getLogger("agent")
logger.setLevel(logging.DEBUG)
traced = Agent(model, tools=[tables], logger=logger)
await traced.run("Can you seat four tonight?", storage=storage)
```

<!-- text=agent-log-record -->
Suppose the first generation uses 320 tokens and the second uses 270, for a total of 590. Read these values from the `agent_inside` attribute of each log record.

```python id=agent-step-limit
search = Agent(model, tools=[tables], limits={"max_steps": 10})
```

```python id=agent-token-budget
limited = await agent.run("Can you seat four tonight?", storage=storage, token_budget=4000)
```

```python id=agent-timeout
import asyncio

try:
    async with asyncio.timeout(15):
        reply = await agent.run("Can you seat four tonight?", storage=storage)
        if reply.status == "completed":
            print(reply.output)
except TimeoutError:
    print("The request timed out.")
```

<!-- text=agent-timeout -->
`asyncio.timeout()` takes seconds. Catch `TimeoutError` outside the `async with` block.

```python id=agent-cancel
import asyncio

pending = asyncio.create_task(agent.run("Can you seat four tonight?", storage=storage))

# When the user cancels
pending.cancel()
try:
    reply = await pending
    if reply.status == "completed":
        print(reply.output)
except asyncio.CancelledError:
    print("Availability check canceled.")
    raise
```

<!-- text=agent-cancel -->
Call `pending.cancel()` to request cancellation. After cleanup, re-raise the `asyncio.CancelledError` from `await pending`.

```python id=agent-errors
from agent_inside import AgentError

for message in messages:
    try:
        reply = await agent.run(message, storage=storage, thread_id=thread_id)
        thread_id = reply.thread_id
        if reply.status == "completed":
            print(reply.output)
    except AgentError as error:
        if error.reason == "thread_conflict" and thread_id:
            saved = await agent.restore(thread_id, storage=storage)
            print(saved.history)
        elif error.reason == "limit":
            print(error.limit_reason)
        else:
            raise
        break
```
