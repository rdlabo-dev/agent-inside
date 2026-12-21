# Connect a model

Pass one model to the agent. Tool selection and review share that connection. Choose a model with function calling. Include image or schema support when using those features. Use credentials from the host's secret store.

### TypeScript

Install the provider you use. Any AI SDK LanguageModelV4 with the required capabilities fits the same entry point.

```ts
import { openai } from '@ai-sdk/openai'
import { createAgent } from '@agent-inside/core'
import { z } from 'zod'

const agent = createAgent({ model: openai.chat('gpt-4.1'), tools })
const answer = await agent.run('How many seats are in this photo?', {
  images: [{ mediaType: 'image/jpeg', data: photoBytes }],
  output: z.strictObject({ count: z.int() }),
})
if (answer.output) console.log(answer.output.count)
```

### Python

Install the OpenAI client alongside the wheel. The caller owns the client lifetime.

```python
from openai import AsyncOpenAI
from pydantic import BaseModel, ConfigDict
from agent_inside import Agent
from agent_inside.providers import chat

class Seats(BaseModel):
    model_config = ConfigDict(extra="forbid")
    count: int

async with AsyncOpenAI() as client:
    agent = Agent(chat(client.chat.completions.create, model="gpt-4.1"), tools=tools)
    answer = await agent.run("How many seats are in this photo?",
        images=[("image/jpeg", photo_bytes)], output=Seats)
    if answer.output is not None:
        print(answer.output.count)
```

Both options are independent and work on a thread too. The tool's result schema describes service data. The per-turn output schema describes the final model reply. Use a JSON object with required fields and no extra properties for wide compatibility. Check for an interrupt before using output. Receipts come from the service and never trigger another generation. Invalid typed answers end with an error before saving. Valid JSON can still state incorrect facts.

Send up to 16 PNG, JPEG or WebP images as bytes up to 4 MiB combined. Images go to the provider on every proposal and review in this turn. The thread stores dialogue, including validated JSON text, and can contain details inferred from the photo. It does not store attachments. Upload again if the model needs the image later. Unsupported providers may reject a request. Choose the connection explicitly and validate uploaded files in the app. The JSON chat endpoint accepts text only.

## Swap the connection

| Provider | TypeScript model | Python connection |
| --- | --- | --- |
| OpenAI | `openai.chat(id)` | `chat(client.chat.completions.create, model=id)` |
| Anthropic | `anthropic(id)` from `@ai-sdk/anthropic` | [Compatibility endpoint](https://platform.claude.com/docs/en/api/openai-sdk) |
| Google | `google(id)` from `@ai-sdk/google` | [Gemini compatibility endpoint](https://ai.google.dev/gemini-api/docs/openai) |
| OpenRouter | [Playground provider](../playground) | `base_url="https://openrouter.ai/api/v1"` |
| Vercel | `gateway(id)` from `ai` | Use a configured Chat Completions client |
| Workers AI | `createOpenAI({baseURL, apiKey}).chat(id)` | [Workers AI account endpoint](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) |
| LiteLLM | Use a configured compatible endpoint | `chat(acompletion, model=id)` |

For compatible endpoints set the client's base URL and API key before passing its create method. Feature coverage varies by model and endpoint. [Transport tests](../test/providers.mjs) use the real OpenAI, Anthropic and Google TypeScript adapters with local responses. [Python tests](../test/model.py) verify the callable contract. No live credentials or model accuracy claims are involved.
