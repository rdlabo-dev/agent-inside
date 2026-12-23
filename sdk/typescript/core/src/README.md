# Core

tool.ts owns schemas and host callbacks. Standalone actions delegate decisions and recovery to the same model-free runtime as forms. catalog.ts derives the available operations and model descriptions from tool definitions. agent/index.ts exposes createAgent. runtime.ts selects request-scoped storage, routes decisions through Turn.action_thread, rechecks access and drives the shared Rust turn. provider.ts translates AI SDK requests and responses. thread.ts serializes access to a conversation. http.ts reads bounded Fetch requests, passes the bytes to Rust for validation and writes JSON or SSE. index.ts is the public entry point.

types.ts defines shared contracts, including the turn result. handlers.ts owns the internal action symbol. agent/types.ts derives the public agent shapes from runtime.ts so the runtime only depends on shared types.

decisions.ts adapts AI SDK choice models, translates review questions and checks the original response. Rust supplies the criteria. openrouter.ts, vercel.ts and cloudflare.ts connect optional providers. The MCP package uses the same model-free agent as an application form. The shared Rust turn owns review outcomes and approval transitions.
