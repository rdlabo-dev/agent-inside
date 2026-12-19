# OpenRouter

The [table lookup](../README.md#ask-about-a-table) uses OpenRouter's
[Chat Completions endpoint](chat-completions.md). Keep `OPENROUTER_API_KEY`
and `OPENROUTER_MODEL` on the server. Set the latter to the full model ID
including the provider prefix. Live generation and review can incur charges.

For a separate reviewer on the same endpoint, set `reviewer` to another
compatible model ID. Both models must support forced function calls. For
a different decision transport, [implement the provider](README.md#implement-the-provider).
The TypeScript AI SDK preset and its automatic tiers do not apply to this
Python connection.
