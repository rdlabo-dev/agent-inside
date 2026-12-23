# Core

tool.ts owns schemas and host callbacks. Forms call the action directly. Its single-tool runtime uses the tool ID as the registration name so saved receipts stay bound to the same action. catalog.ts derives the available operations and model descriptions from tool definitions. agent/index.ts exposes createAgent. runtime.ts selects request-scoped storage, routes decisions through Turn.action_thread, rechecks access and drives the shared Rust turn. provider.ts translates AI SDK requests and responses. thread.ts serializes access to a conversation. http.ts reads bounded Fetch requests, passes the bytes to Rust for validation and writes JSON or SSE. index.ts is the public entry point.

types.ts defines shared contracts, including the turn result and the context required by a tool registry for chat and MCP. handlers.ts owns the internal symbol for access checks, reads and actions. agent/types.ts derives the public agent shapes from runtime.ts so the runtime only depends on shared types.

decisions.ts adapts AI SDK choice models, translates review questions and checks the original response. Rust supplies the criteria. openrouter.ts, vercel.ts and cloudflare.ts connect optional providers. MCP uses that same single-tool runtime with the server version and keeps wire arguments separate from host decisions. The shared Rust turn owns review outcomes and approval transitions.
