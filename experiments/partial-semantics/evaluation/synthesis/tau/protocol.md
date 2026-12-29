# English τ²-bench transfer protocol

## Fixed population

Use the [text-v1 frame](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/data/tau2/benchmarks/text.json), revision `regional-release-data-v16`, and the original [manifest](manifest.json) with SHA-256 `a0e372ec30b8b38b98b0345e861e9759f86d3c85fe12a0c0261af706582dccb5`. For each domain, rank its 50 English canonical IDs by SHA-256 of the following UTF-8 string. Each `\n` represents one LF. Preserve the exact ID and omit the trailing newline.

```text
agent-inside/606/tau/text-v1/en/v1\n{domain}\n{canonical_id}
```

Take the ten smallest digests in byte order, break ties by ID and retain release order. Reserve the other 120 English tasks and all translations. This release has no Japanese cell. No τ² task informs selection or tuning. Earlier experiments covered all 150 English IDs under other conditions. Sampling used ID lists before inspecting prior conversations or rewards for this check.

## Independent runs

Run B0 and three locked candidates separately on the same 30 English tasks, one trial (index 0) per task and arm, for 120 planned conversations. Start each conversation fresh and share no model responses. Keep the [SDK step limit](../../../../../runtime/src/policy.rs#L1), history handling, simulated tools and domain instructions fixed. Use the ChatGPT development profile with `gpt-6-luna` and reasoning effort `none` for the agent, simulator and required model judges. Omit the model seed and disable parallel agent tool calls.

The [bridge](../../../../../benchmark/bridge.py#L86-L98) carries input definitions and [text or null results](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/data_model/message.py#L554-L566). The [SDK adapter](../../../../../benchmark/agent.mjs#L68-L94) supplies no table layout. Keep strings opaque, even when they contain JSON. Under the [candidate policy](../policy.mjs), only removal of the [opening sentence](../../../../../runtime/src/lib.rs#L364-L375) can change the request for a fixed history. Running equivalent arms independently measures how much outcomes can vary with the same request policy. Simulator choices, different histories and service drift can also affect comparisons.

## Reporting

Use the released [preset](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/runner/presets.py) and [requested aggregation](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/metrics/benchmark.py#L473-L558). Report `export_submission(...).requested` for the partial English sample. Average scored rewards within task, tasks within cell and cells equally. Preserve infrastructure errors, unscored and missing counts. Compare paired changes only where both arms scored.

Separate agent usage from simulator and judge usage. Retain failures and missing usage. Client counts cannot reveal service-internal retries. The custom agent, model settings and sample preclude a leaderboard claim. Keep this external comparison separate from candidate ranking.
