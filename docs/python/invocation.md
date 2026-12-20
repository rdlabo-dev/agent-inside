# Run options

Use trusted request data to set limits, instructions and context. Never
forward an arbitrary request body as keyword arguments.

## Set limits for one run

```python
result = await agent.run(
    message, context=shop, instructions="Report exact counts.",
    limits={"max_steps": 3, "token_budget": 8000}, on_event=observe,
)
```

Pass a dictionary of integer limits under `limits` for the following controls.

| Limit | What it controls |
| --- | --- |
| `token_budget` | [Remaining tokens](usage.md) for this run. Zero skips inference. A response may cross the threshold. |
| `max_steps` | Generation attempts, including corrections and transport retries. The default is five. Zero skips generation. |
| `max_parallel_reads` | Independent reads in one step. The default is one. Choose a positive value your services can handle. |
| `max_tool_output_bytes` | Size of tool results sent to the model, in bytes. The minimum is 128. An omitted result cannot establish a total. |
| `max_output_tokens` | Positive output cap per generation. A custom provider must declare and enforce `generate(..., *, max_output_tokens=None)`. |
| `timeout_ms` | Deadline in milliseconds, including the wait for a thread lock. Expiry raises `asyncio.TimeoutError`. |
| `max_retries` | Retries after a retryable generation failure. Zero disables transport retries. Review corrections still count toward `max_steps`. |

For example, `limits={"timeout_ms": 5000}` gives the call five seconds,
including time in the queue. Cancellation does not undo a dispatched write.
[Recover the original run](execution.md) before trying again.

## Parallel reads

Use `limits={"max_parallel_reads": 3}` only when your services can handle
three independent reads together. The runtime checks the [whole batch](api.md#parallel-reads)
before dispatch. An oversized batch consumes a step and runs no tools.

## Supply temporary screen data

For screen data that the model can see, pass `ephemeral={"screen": "inventory"}`.
Use a JSON object of at most 16 KiB.
Resupply it each turn. The model may repeat these values in a saved answer
or a tool argument. Keep private services in `context`.

## Observe one lifecycle

Use [streaming](api.md#agentrun_streamed) to observe progress or
[request a typed result](structured.md). See the [option list](api.md#agentrun).

## Correct a running task

Pass `steering=queue` to `agent.run`. The [queue](../../runtime/README.md#context-and-corrections)
belongs to the authenticated caller. Its synchronous `peek()` returns a
correction or `None`. Remove the correction only on `ack(text)`.
A correction clears the pending proposal and current read evidence. Limits
continue to apply. Once approval or execution begins, save later input
for a new turn.
