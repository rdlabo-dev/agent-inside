# Core

tool.ts owns schemas and host callbacks. catalog.ts derives the available operations and model descriptions from tool definitions. agent.ts rechecks access and drives the shared Rust turn. provider.ts translates AI SDK requests and responses. thread.ts serializes access to a conversation. result.ts defines the shared turn result. http.ts adapts Fetch requests. index.ts is the public entry point.

decisions.ts adapts AI SDK choice models, translates review questions and checks the original response. Rust supplies the criteria. openrouter.ts, vercel.ts and cloudflare.ts connect optional providers. The MCP package uses the same model-free agent as an application form. The shared Rust turn owns review outcomes and approval transitions.
