# Shared turn

The host sends JSON facts to Turn.step. Rust selects the next operation. types.rs defines the turn and stored session data. lib.rs owns generation, review, limits and retry. thread.rs owns the conversation, preview, approval, durable claim and recovery. Both native Python and WebAssembly use this implementation.

Bindings validate application and model data, perform I/O, measure requests and hold the thread lock through each transition. Commit a requested save before executing the subsequent operation. A saved claim can only be reconciled. A repeated decision cannot dispatch another write.
