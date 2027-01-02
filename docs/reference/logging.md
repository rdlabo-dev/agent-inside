# Logging

Pass an existing logger to see which tools ran, which model tier was selected and how long each step took. The SDK disables diagnostic logging by default.

```ts
const agent = createAgent({ model, tools, logger: console })
```

```python
import logging

agent = Agent(model, tools=tools, logger=logging.getLogger("agent"))
```

TypeScript sends one object to `debug`, `info` (or `log` for NestJS), `warn` or `error`. You can also pass a Pino or Winston instance. Python sends a readable message with structured fields on `record.agent_inside`. Configure levels and destinations in your app. For example, use `logging.basicConfig(level=logging.DEBUG)` in a standalone Python script. Keep logs off stdout when using a stdio transport.

Enable debug for individual calls. Completed and pending turns use info. Other stops such as `outcome_unknown` use warning. Errors use error. Both SDKs use the field names below.

| Field | Type | When and what the SDK records |
| --- | --- | --- |
| `message` | string | TypeScript entry. Python logs the readable message separately. |
| `event` | string | Always. `generate`, `read`, `preview`, `execute`, `routing`, `compression` or `turn`. |
| `durationMs` | number | Elapsed milliseconds. For `routing` and `compression`, this starts after the decision and can be zero. Use the corresponding `generate` event to time the model call. |
| `operation` | string | Turn operation, one of `run`, `propose`, `approve`, `reject` or `restore`. |
| `tool` | string | Tool name when available. |
| `purpose` | string | Internal model call purpose, `classify` or `compress`. Absent for ordinary generation. |
| `tier` | string | Effective routing tier on `routing` and tiered `generate` events, one of `routine`, `reasoning` or `advanced`. Omitted when a separate router classifies the question. |
| `classification` | string | Routing outcome, one of `selected`, `below_threshold` or `invalid`. |
| `confidence` | number | Raw classifier-reported confidence when valid. It is not a calibrated probability. |
| `compressionOutcome` | string | Compression outcome, one of `accepted`, `invalid`, `unavailable`, `skipped_budget`, `skipped_request_size`, `skipped_oversized_pair`. |
| `tokens` | number | Reported usage for a model call. |
| `totalTokens` | number | Turn usage when the SDK can determine a valid total for every model call. An error response can still report usage. |
| `finishReason` | string | `completed`, `pending`, `outcome_unknown` or a [stop reason](errors.md#when-a-turn-stops). |
| `actionStatus` | string | Stored receipt status, one of `completed`, `declined` or `not_executed`. |
| `limitReason` | string | [Specific limit](context.md#limits) when known. |
| `failed` | Boolean | A call threw. A finish reason may be absent. |
| `reviewFailures` | number | Count of reviewer exceptions and timeouts on this turn. Omitted when zero. |

Check `reviewFailures` on the `turn` event even when the turn completed. A reviewer requesting a retry is normal operation and does not increment this count.

An `execute` event times the callback. Check the receipt for the business outcome. A completed turn can record a declined action. Filter `generate` events by `purpose` to measure classification or compression time and usage.

Pass the same option to `createMcpServer`, `create_mcp_server` or `register_tools` for MCP reads and action turns. Direct calls use their own diagnostics. Pass a logger with the TypeScript call options or enable DEBUG on the Python logger named agent_inside.tools. Use stable tool names without personal data. Entries omit prompts, arguments, outputs, exception messages and identifiers for threads and actions. Keep thread IDs and proposal IDs out of your app’s own logs as well.

Use `agent.stream()` for UI updates during compression (`compress`), generation (`generate`), tool selection (`tool`), lookups (`read`), and previews (`preview`). The SDK isolates logger failures so they do not affect stream updates.
