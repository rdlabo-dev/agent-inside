# Scoring and resource accounting

τ² [multiplies the applicable rewards](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/evaluator/evaluator.py#L232-L271) specified by each task. Its [success test](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/metrics/agent_metrics.py#L12-L16) accepts rewards within 0.000001 of one. A scored zero is a failed task and stays in the average.

The [requested score](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/metrics/benchmark.py#L446-L461) covers the 30 selected English tasks. It [averages scored rewards](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/metrics/benchmark.py#L509-L556) within each task, then tasks within each domain, then the three domains equally. [Infrastructure and unexpected errors](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/metrics/benchmark.py#L352-L369) leave the denominator. A recorded trial without a reward is otherwise unscored. An absent trial is missing. Either gap, or a domain with no scored trial, leaves the requested score undefined. Paired gains and losses compare rewards only where both arms scored.

Sum reported input and output tokens once across agent, simulated user and judges. Cached tokens already count as input. Include failed calls and [retries](https://github.com/sierra-research/tau2-bench/blob/9daa383b5fe51615248e320759c86a9e100ba5fa/src/tau2/runner/progress.py#L54-L109), flag missing usage and count only the final trial outcome. Client records cannot separate internal provider retries.

Sum request durations by role, tracking concurrency waits separately. [Agent message time](../../../../../benchmark/bridge.py#L66-L132) includes startup and overlaps request time. Keep it separate. Concurrent durations can exceed wall time.

[Equivalent policies](../policy.mjs#L71-L103) run independently without response reuse. Identical histories can produce identical requests while sampled replies and subsequent histories diverge. Differences between such arms show run-to-run variation and cannot establish a policy benefit.

## How to read timing and intervention counts

The [per-task ledger](task-costs.csv) includes all known provider calls and distinguishes simulator and judge work from agent work. The [arm summaries](arm-costs.csv) give sample counts, medians and nearest-rank p95. Times use milliseconds.

- `retained_wall_ms` measures the saved conversation through its last turn. It excludes scoring and abandoned attempts. It includes the simulated user.
- `retained_agent_ms` sums agent-message durations saved in that conversation. `agent_ms` is populated only when those durations exhaust the whole bridge log for the method. A disconnected call can leave an unlinked duration. Do not guess its task from file order.
- `agent_service_ms` sums all observed agent requests for a task, including failed calls but excluding waits for a concurrency slot. The [role ledger](usage.csv) reports those waits separately. Service times overlap across conversations.
- In [request changes](activation.csv), `first` means the first provider request in each user turn. Each row groups attempts by step, edit, change in serialized bytes, plan activity, result display changes, fallback and HTTP status. The local check compared request fingerprints, serialized sizes and policy decisions. Transport failures stay visible. The [offline hook check](hook.mjs) demonstrates the request transformation on a fixed history.

## What repeated operations mean

The [conversation diagnostics](tau-actions.csv) summarize final scored conversations. Each method has an overall row and three domain rows. The agent never receives reference actions. This retrospective audit uses evaluator metadata to classify tools and leaves the official grade unchanged. Recomputing these counts requires the archived conversations.

- **Replies** count generated assistant text without tool calls, using the usage marker to exclude the initial greeting. A repeat is another occurrence of the same nonempty text in the conversation after trimming outer whitespace. Paraphrases are outside this test.
- **Executions** count assistant calls joined by ID to executed receipts, including tool errors. Simulator user actions are excluded. Each subsequent occurrence of the same tool name and arguments within one conversation counts once. JSON object key order is ignored. Array order and value types are retained. Compare the returned content string with the most recent such call. Cross-turn repeats have an intervening user message without tool calls.
- **Write-typed repeats** use domain and tool name from assistant reference actions marked `write` in the evaluator's `action_checks`. The reference list covers only some tools. Of the remaining repeats, `lookup_named_repeats` counts names beginning with `get_` or `search_`. The remainder goes to `other_repeats`. A name does not certify read-only behavior. Repeating a write request does not establish a second state change. Intervening actions, errors or new requests can make a repeat necessary.
- **Unscored DB checks** count retained boolean DB diagnostics when `DB` is absent from the task's reward basis. The subset with reward one and a mismatch is reported separately. Neither a mismatch nor a pass establishes authorization, disclosure or approval compliance.
