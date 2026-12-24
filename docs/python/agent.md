# Agent · Python

## Create a chat

This chat uses your restaurant’s [`tables` lookup](tools.md#wrap-a-lookup). Install `openai` and set `OPENAI_API_KEY` on the server. Hosted requests may incur charges.

```python
from openai import AsyncOpenAI
from agent_inside import Agent, memory_storage
from agent_inside.providers import create_openai

# Inside your app’s async handler
async with AsyncOpenAI() as client:
    storage = memory_storage()
    model = create_openai(client)("gpt-4.1")
    agent = Agent(model, tools=[tables])
    reply = await agent.run("A table for four tonight?", storage=storage)
    if reply.status == "completed":
        print(reply.output)
```

> We have tables at 7 PM and 8 PM.

Run the following calls inside the open client block in your async handler.

## Connect your app

### Give instructions and pass screen data

The guest has selected four seats at the West venue. Pass those selections for this turn with `ephemeral`. Use `instructions` for your app’s rules.

```python
answer = await agent.run(
    "What times are available here?",
    storage=storage,
    instructions="Use the 24-hour clock.",
    ephemeral={"venue": "West", "guests": 4},
)
if answer.status == "completed":
    print(answer.output)
```

> At West, we have tables for four at 19:00 and 20:00.

Both fields are visible to the model. Keep permissions and database access in [tool context](tools.md#check-access-with-enabled-and-context). Scope the lookup to the authorized venue in your service.

<a id="files"></a>
<a id="send-an-image"></a>

### Identify a dish from a photo

Validate uploads in your app and choose a model and reviewer that support the file types you send. Start with the JPEG bytes from the guest’s upload.

```python
photo = {"media_type": "image/jpeg", "data": photo_bytes}
description = await agent.run("What dish is this?", storage=storage, files=[photo])
if description.status == "completed":
    print(description.output)
```

<a id="send-multiple-files"></a>

### Attach a photo and a menu

To match the photo to a menu item, send both files in one turn. Attach the files again whenever another turn needs them.

```python
# menu_pdf contains the PDF bytes
files = [photo, {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"}]
match = await agent.run("Which menu item matches the photo?", storage=storage, files=files)
```

<a id="output"></a>
<a id="request-a-typed-reply"></a>

### Get a typed reply

For a menu picker, replace the last call with one that returns a name or a missing match.

```python
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run(
    "Which dish on the menu is in this photo? Return null for the name if there is no match.",
    files=files,
    output=MenuMatch,
    storage=storage,
)
if dish.status == "completed" and isinstance(dish.output, MenuMatch):
    print(dish.output.dish_name or "No match")
```

A match prints `Margherita`, for example. Omit `output` for plain text or `files` for a typed reply to a text question.

## Serve chat over HTTP

### Add an authenticated route

Authenticate the caller, enforce CSRF protection and check access to the requested thread. In an ASGI POST route, supply the caller’s context and scoped storage.

```python
await agent.handle(scope, receive, send, context=context, storage=storage)
```

### Send a question

[Send two questions from the browser](../guides/http.md#ask-a-question) to `POST /chat`. The second request carries the first reply’s `threadId`. Check that “What about six?” returns only 20:00. Start a new chat by omitting the ID.

### Display progress

Send `Accept: text/event-stream`. Display each `progress` event, then handle the final `result` or `error`. The final event contains the answer. Progress reports stages without streaming individual tokens.

```text
event: progress
data: "generate"

event: result
data: {"status":"completed","output":"We have a table at 8 PM."}
```

[HTTP requests, events and limits](../reference/http.md)

## Choose models

<a id="connect-a-model"></a>

### Switch providers

Keep `tables` and change the connection. For Google, install `google-genai` and set `GEMINI_API_KEY`.

```python
from google import genai
from agent_inside.providers import create_google

async with genai.Client().aio as google_client:
    gemini = create_google(google_client)("gemini-2.5-flash")
    alternate = Agent(gemini, tools=[tables])
    answer = await alternate.run("A table for four tonight?", storage=storage)
```

### Route questions by difficulty

Use a small model for routine lookups and a more capable one for complex requests. Provide all three tiers to enable routing.

```python
openai = create_openai(client)
routed = Agent({
    "routine": openai("gpt-4.1-nano"),
    "reasoning": openai("gpt-4.1-mini"),
    "advanced": openai("gpt-4.1"),
}, tools=[tables])
```

### Choose a reviewer

If the guest asks for four seats and the model proposes six, the reviewer can reject the call before it runs. To have Google check the OpenAI model’s proposals, create and run this agent while both clients are open.

```python
reviewed = Agent(model, reviewer=gemini, tools=[tables])
```

[Providers, routing and review](../reference/python-models.md)

## Manage a run

### Log calls and track token usage

A logger records tool calls, review decisions and reported token usage. Look for `tokens` per model call and `totalTokens` on the turn. This example sets a 4,000-token budget and a 15-second timeout.

```python
import asyncio
import logging

traced = Agent(model, tools=[tables], logger=logging.getLogger("agent"))
async with asyncio.timeout(15):
    reply_with_budget = await traced.run(
        "A table for four tonight?", storage=storage, token_budget=4000,
    )
```

For example, a generation can use 320 tokens while the entire turn, including review and a second generation, uses 790. Look for these fields in the logs.

```json
[{"event":"generate","tokens":320},{"event":"turn","operation":"run","totalTokens":790}]
```

A single response can exceed the remaining budget. The SDK checks usage before the next call.

### Cancel a request

For a user cancellation, cancel the task running `agent.run` and let `asyncio.CancelledError` propagate. If a write has started, [check the original operation](approval.md#if-the-reply-is-lost) before retrying.

### Handle a stopped turn

For a follow-up, keep the original thread ID. If another request updated the conversation, reload the saved history before asking the guest to continue.

```python
from agent_inside import AgentError

if reply.thread_id:
    try:
        next_reply = await agent.run("What about six?", storage=storage, thread_id=reply.thread_id)
        if next_reply.status == "completed":
            print(next_reply.output)
    except AgentError as error:
        if error.reason == "thread_conflict":
            saved = await agent.restore(reply.thread_id, storage=storage)
            print(saved.history)
        elif error.reason == "limit":
            print(error.limit_reason)
        else:
            raise
```

For `request_size`, shorten the input. For `token_budget`, review usage before changing the budget. If restore also fails, check the guest’s scope and thread ID before retrying.

[Agent API](../reference/python-agent.md) · [Stop reasons](../guides/recovery.md#stopped-turns) · [Log fields](../guides/context.md#observing-calls)
