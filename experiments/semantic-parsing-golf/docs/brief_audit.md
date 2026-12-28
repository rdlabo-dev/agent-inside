# Original brief audit

| Section | Evidence and remaining limits |
| --- | --- |
| 1. Objective | A dependency-free partial parser extracts selected local relations deterministically. [Public UD](ud_evaluation.md) exposes the remaining general-language coverage gap: none of the scored quantity or negation edges was recovered. |
| 2. Background | The [integration study](integration.md) compares descriptions without touching returned values. Tokens saved from prompt text alone are not treated as a downstream win. |
| 3. Requirements and targets | Native and Wasm builds use no external runtime dependencies, language setting, model, API calls or downloads. Golf and Tiny meet the 1,000/5,000-byte source targets; the default Wasm library is below 100,000 bytes. Variant F achieved 100% relation precision on synthetic dev and held-out eval only; public precision could not be estimated. The default missed the 256-character P95 target (see below). |
| 4. Research | The [survey](research.md) covers the listed papers, approaches and projects. External accuracy, latency and size were not independently benchmarked on a common task. The report is retrospective; it does not establish that every source was reviewed before implementation. |
| 5. Expected behavior | `tests/contract.rs` exercises quantity orders, independent quantities, constraints, negation, schemas and ambiguity. |
| 6. Architecture | The [design](architecture.md) documents spans, Unicode scanning, states, cue tables and local composition. Open-vocabulary attachment, general recursive parsing, bit packing, and build-time rule generation were not demonstrated. The proximity ablation illustrates the risk of attaching an unknown neighbor solely from its position. |
| 7. Implementation experiments | Six runnable variants A–F are compared, including the opt-in ablations; no optional learned parser was added. |
| 8. Size competition | The [size report](../benchmarks/results.json) includes raw/gzip source, cue data, raw/gzip Wasm, incremental native size and peak memory, with shared code accounted for. Distinct tiers are tested, not claimed to be globally optimal. |
| 9. Benchmark | Public UD is now evaluated separately from the hand-labeled 48 dev/71 held-out fixtures. UD contributes relation metrics for two projected labels; the synthetic benchmark supplies the broader semantic graph, span, latency, throughput and memory metrics. The agent-query fixtures are synthetic proxies, not verified production logs. |
| 10. Optimization loop | [14 measured dev configurations and ablations](optimization.md) use the same frozen dev fixtures, include failed alternatives and bytes per correct relation, and report size/F1 and size/F1/latency frontiers. These are runnable configurations, not evidence of 14 separate historical implementation cycles. |
| 11. Agent Inside integration | All seven perspectives and all five offline encodings are documented. The opt-in live harness records answer accuracy, input/output/total tokens and end-to-end latency, but no live numbers were measured. |
| 12. Deliverables | Standalone crate, Wasm, tests, scripts, reports, charts and [draft PR #599](https://github.com/rdlabo-dev/agent-inside/pull/599). No production runtime, public API or existing benchmark changes. |
| 13. Final goal | The [README](../README.md#final-goal) answers across all budgets. At 854 bytes Golf proves narrow quantity extraction on fixtures, not broad reliability on arbitrary text. |

## Latency follow-up

The stored synthetic run recorded 302.84 µs held-out and 1,047.05 µs dev
P95 for Variant F on 256-character inputs. A fresh dev run measured 113.17 µs
without parser changes, so the stored timing is not a stable baseline.
Numbers can trigger repeated scans through packed cue strings (e.g., entity,
unit, suffix and particle matching). The matchers compare ASCII case without
allocating lowercase copies; the small lowercase allocation in negation is
not on the per-anchor matching path.

A dev-only trial skipped a repeated right-hand lookup when no unit or suffix
was found. It measured 102.48 µs P95, kept 100% dev precision and 90.9% recall,
and raised Micro/Small accounted source from 9,979 to 9,982 gzip bytes.
This did not establish the ≤100 µs target, so the trial was not retained.
Hardware profiling was unavailable on this host; these timings do not attribute
the latency difference to one cause. No held-out or UD data was used to select a
parser change.
