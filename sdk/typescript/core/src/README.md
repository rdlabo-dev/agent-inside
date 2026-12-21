# Core

tool.ts owns schemas and host callbacks. agent.ts drives the shared Rust turn. provider.ts translates AI SDK requests and responses. thread.ts serializes access to a conversation. result.ts defines the shared turn result. http.ts adapts Fetch requests. index.ts is the public entry point.
