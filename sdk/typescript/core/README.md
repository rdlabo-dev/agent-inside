# @agent-inside/core

Define one typed lookup with `tool()`. Call it directly or pass it to `createAgent({ model, tools })`.

By default, actions save a preview in durable storage and wait for approval. A trusted host can call an action directly with `preview: false` for an authorized immediate change without thread storage. Chat actions still require scoped storage.

[Start with a lookup](https://github.com/rdlabo-dev/agent-inside/blob/main/docs/typescript/README.md)
