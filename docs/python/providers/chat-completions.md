# Chat Completions

Pass an async Chat Completions function to `chat`. The [table lookup](../README.md)
uses the official OpenAI client. Install `openai` separately and set
`OPENAI_API_KEY` and `OPENAI_MODEL` on the server.

```python
import os
from contextlib import asynccontextmanager
from openai import AsyncOpenAI
from agent_inside.providers import chat

@asynccontextmanager
async def connect():
    async with AsyncOpenAI(max_retries=0) as client:
        yield chat(client.chat.completions.create, model=os.environ["OPENAI_MODEL"])
```

Reuse the client across runs. Set `base_url` and `api_key` on the client for
[a compatible endpoint](openrouter.md). Choose a trusted HTTPS endpoint.
The client controls retries, timeouts and redirects. Automatic retries can
add requests and cost that the turn cannot see. For a 60-second timeout
without redirects or retries, use the following OpenAI Python 3.x settings.

```python
from openai import DefaultAsyncHttpx2Client

client = AsyncOpenAI(
    timeout=60,
    max_retries=0,
    http_client=DefaultAsyncHttpx2Client(follow_redirects=False),
)
```

## LiteLLM

Configure credentials in the app and use LiteLLM model IDs. Disable LiteLLM
retries as well as any underlying client retries so one review issues one
request. Some LiteLLM errors omit the original usage or `Retry-After` header.
Agent Inside can only report the fields the client exposes.

```python
from functools import partial
from litellm import acompletion
from agent_inside.providers import chat

create = partial(acompletion, num_retries=0)
model = chat(create, model="anthropic/your-model", reviewer="gemini/your-reviewer")
```

## Model requirements

Use a non-streaming async function, bound method or object with an async
`__call__` method. It must accept keyword arguments and return a dictionary
or an SDK object with `model_dump()`. Choose models
that support function calls, forced function selection and
`parallel_tool_calls=False`. Each review uses a separate request with the
runtime rubric. Omit `reviewer` to use the generation model. For independent
clients, [bind their methods separately](README.md#progress-and-independent-review).

See [result fields and usage](../api.md#result) for reported token counts and cost.
