# Choose a connection

Keep the [table lookup](../README.md#ask-about-a-table) and pass the provider
as the first argument to `Agent`. In `first.py`, change only `connect()`.
Yield the provider while the client is open. The same [connection works in Starlette](../http.md#ask-once).

## Connect a Chat Completions model

| I have… | Pass to `chat` |
| --- | --- |
| An OpenAI or compatible endpoint | [The async client’s `chat.completions.create`](chat-completions.md) |
| An OpenRouter account | [An async client configured for OpenRouter](openrouter.md) with `chat.completions.create` |
| LiteLLM | [`acompletion`](chat-completions.md#litellm) |

For your own transport, [implement the provider](#implement-the-provider).

## Progress and independent review

For separate endpoints, bind generation and review to their respective providers.
Only send conversation and evidence to an authorized reviewer. Reuse the application's async clients
across runs and close them on shutdown.

```python
from agent_inside import Agent
from first import tools

async def ask(model, reviewer, question):
    class Provider:
        generate = model.generate
        review = reviewer.review

    agent = Agent(Provider(), tools=tools)
    async for event in agent.run_streamed(question):
        if event["type"] == "run.completed":
            result = event["result"]
            if result.status == "completed":
                return result.text
            raise RuntimeError(result.error_code or result.status)
```

Only the final stream event contains the result. Earlier events expose
progress metadata. Use `contextlib.aclosing` if you may exit iteration early.
Python task cancellation still raises `CancelledError`. Keep the trusted `run_id` for [recovery](../execution.md).
Check `status` for `interrupted` when confirmation is needed or `error` for
provider failures. The detailed `finish_reason` remains available. Check `error_code` and `retry_after_ms` for details.

## Implement the provider

Both methods can be synchronous or asynchronous. Your adapter calls the
model and converts its response into Python values. Per-turn host
instructions are included in `system` and in `rubric["instructions"]`.
Keep them separate from user messages.

- `generate(question, *, tools, history, tier, system)` receives the offered
  tools keyed by name. Declare an optional keyword-only `max_parallel_reads`
  parameter to receive the runtime limit. To support output caps, also declare
  `max_output_tokens=None` as a keyword-only parameter and enforce it on generation.
  The built-in Chat Completions
  adapter requests serial calls when the limit is one. Map `tier` to your model and pass the instructions,
  conversation and tools to it. Return a proposal such as
  `{"calls": [{"name": "stock", "args": {"sku": "red"}}]}` or
  `{"text": "12 red bottles"}`. The runtime executes accepted calls and
  supplies their results in `history` on the next generation.
- `review(question, proposal, *, tools, history, rubric)` receives **one**
  proposed call at a time, such as `{"name": "stock", "args": {"sku": "red"}}`.
  Check it against the question, rubric and evidence. Ordinary replies skip
  this callback. Use [structured answers](../api.md#structured-answers)
  when the application needs to validate the shape of a reply.
  The `tools` mapping contains only the current offer. Annotated reads include
  `outputSchema`. Return `"accept"` or a correction verdict such as `"retry"`. Reserve
  `"arguments"` for calls. A live adapter needs an independent review.

For tier selection, a provider can implement `classify(question)`. The runtime
skips classification during recovery and when the turn has no remaining tokens.
Retries advance through eligible tiers in capability order. Supply actual charges in `Metered`.

For a token limit, wrap each classification, generation and review in
`Metered(value, tokens)` from `agent_inside`. Without complete counts,
the total token count is unknown. See the [binding reference](../../../runtime/README.md#use-the-installed-python-wheel)
for input types, verdicts, pricing, provider failures and prior turns.
