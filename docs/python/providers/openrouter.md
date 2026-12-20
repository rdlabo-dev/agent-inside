# OpenRouter

In the [table lookup](../README.md#ask-about-a-table), replace the client
and model setup with the following lines. Set `OPENROUTER_API_KEY` and
`OPENROUTER_MODEL` on the server. Use a full model ID including the provider
prefix. Live generation and review can incur charges.

```python
async with AsyncOpenAI(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.environ["OPENROUTER_API_KEY"],
    max_retries=0,
) as client:
    model = chat(client.chat.completions.create, model=os.environ["OPENROUTER_MODEL"])
    # Run the same table lookup here.
```

To review with a second model, pass its full ID as `reviewer` to
[`chat`](chat-completions.md#model-requirements).
