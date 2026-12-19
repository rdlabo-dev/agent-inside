# OpenAI-compatible Chat Completions

[Install the `chat` extra](../README.md) and set `OPENROUTER_API_KEY` and
`OPENROUTER_MODEL` on the server. Pass the connection to `Agent(model, tools=[tables])`
as in the [table lookup](../README.md). Live requests may incur charges.

```python
import os
from agent_inside.providers import openai_compatible

model = openai_compatible(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.environ["OPENROUTER_API_KEY"],
    model=os.environ["OPENROUTER_MODEL"],
)
```

The model must support function calls, forced function selection
and `parallel_tool_calls=False`.
Each review uses a separate request with the runtime rubric. Set
`reviewer="another-model-id"` to review with a different model on the same endpoint.
Use a trusted HTTPS API root including the version. The adapter appends `/chat/completions`.

See [result fields and usage](../api.md#result) for token counts and cost.
