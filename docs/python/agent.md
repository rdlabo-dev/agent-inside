# Agent · Python

## Create a chat

Use `tables` and `storage` from [Quick Start](README.md#1-call-a-tool-directly). Install `openai` and set `OPENAI_API_KEY` on the server. Hosted requests may incur charges.

```python
from openai import AsyncOpenAI
from agent_inside import Agent
from agent_inside.providers import create_openai

# Inside your app’s async handler
async with AsyncOpenAI() as client:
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
```

Both fields are visible to the model. Keep permissions and database access in [tool context](tools.md#check-access-with-enabled-and-context). Scope the lookup to the authorized venue in your service.

<a id="files"></a>
<a id="send-an-image"></a>
<a id="send-multiple-files"></a>

### Attach a photo and a menu

Use a model and reviewer that accept JPEG and PDF. Check file type and size before sending the two byte strings (`photo_bytes` and `menu_pdf`). Attach them again if a later turn needs them.

<a id="output"></a>
<a id="request-a-typed-reply"></a>

### Get a typed reply

Ask which dish matches the photo. Set `output` to get a dish name your app can display.

```python
from pydantic import BaseModel, ConfigDict

class MenuMatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dish_name: str | None

dish = await agent.run(
    "Which dish is in this photo? Return null for the name if there is no match.",
    files=[
        {"media_type": "image/jpeg", "data": photo_bytes},
        {"media_type": "application/pdf", "data": menu_pdf, "filename": "menu.pdf"},
    ],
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

Send `Content-Type: application/json` to the same POST route for the first question and each follow-up. Use the `threadId` returned by the first request.

```json
{"question":"A table for four tonight?"}
```

```json
{"threadId":"<returned UUID>","question":"What about six?"}
```

### Display progress

Send `Accept: text/event-stream`. Display each `progress` event, then handle the final `result` or `error`. The answer arrives in the result.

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

A single response can exceed the remaining budget. The SDK checks usage before the next call.

### Cancel a request

For a user cancellation, cancel the task running `agent.run` and let `asyncio.CancelledError` propagate. If a write has started, [check the original operation](approval.md#if-the-reply-is-lost) before retrying.

### Handle a stopped turn

Catch `AgentError` and inspect `reason`. For `limit`, check `limit_reason` to distinguish a large request from an exhausted token budget. For `thread_conflict`, restore the thread before continuing. Handle exceptions from your own service separately.

[Agent API](../reference/python-agent.md) · [Stop reasons](../guides/recovery.md#stopped-turns) · [Log fields](../guides/context.md#observing-calls)
