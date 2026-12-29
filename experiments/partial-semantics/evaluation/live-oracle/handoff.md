# Live oracle handoff · 2026-12-29 16:13 JST

**Stopped at the owner's request during development. No adoption decision.**
Only Luna ran. The 17,554 recorded trials comprise 4,320 original prompts,
4,320 localized prompts, 4,968 falsification calls and 3,946 of 24,600
development paths. All 82 development arms appear, with only part of the
first repetition. Neither confirmation panel ran. The pilot is included
once. No SDK, application or public API changes.

Recorded usage was 4,365,893 input and 152,380 output tokens (4,518,273
total), 20,168 logical model calls, 2,091 tool reads and 18,041 user turns.
There were 308 HTTP 429 and 15 HTTP 502 events. The journals retain them
separately. In-process backoff contributes to elapsed time. The first
three 429s preceded restarts, so their delays are outside the completed
trials. The stop may have interrupted up to six jobs. Their partial costs
and provider usage for failed requests are unknown. Shared throttling
makes latency comparisons particularly uncertain. No paid API price or
time to first token was available. See [protocol](protocol.md) and
[SDK measurement](sdk.md).

## Paired observations

Raw success includes correct holds. Token differences are sums on matched
trials. Latency is the difference in medians in milliseconds. The precision
needed in real use remains unknown. Status applies to the tested claim.
These comparisons were inspected during collection. Intervals are descriptive
and unadjusted for multiple comparisons. Do not treat them as confirmatory.

| Hypothesis | Baseline | Variant | Δ input | Δ output | Δ total | Δ p50 ms | Required precision | Decision | Reason |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| Q4 vs Q3 answer vs candidate gain | 39/44 | 41/44 | −18,549 | −154 | −18,703 | −2,548 | Unknown | INCONCLUSIVE | 116 → 98 turns, one new unsupported assertion |
| Q5 vs Q0 look ahead | 40/44 | 38/44 | +2,828 | +93 | +2,921 | −565 | Unknown | REJECT | Mean-only objective fails on refusals |
| Q6 vs Q0 ask locally | 40/44 | 43/44 | −31,315 | −575 | −31,890 | −1,711 | Unknown | INCONCLUSIVE | 195 → 148 calls but 101 → 103 turns |
| R6 vs R0 direct description | 37/54 | 43/54 | −57,150 | −923 | −58,073 | −1,957 | Unknown | CONDITIONAL | Exact display semantics required |
| N6 vs N0 resolve into sentences | 43/44 | 42/44 | −916 | +34 | −882 | +170 | Unknown | INCONCLUSIVE | One new unsupported assertion |
| N7 vs N0 project | 43/44 | 41/44 | −3,099 | 0 | −3,099 | +51 | Unknown | REJECT | Removing qualifiers can collapse answers |
| P5 vs P0 direct correction | 38/41 | 39/41 | −23,472 | −377 | −23,849 | −1,045 | Unknown | REJECT | Premature on partial records |
| G1 triples vs text | 1,381/2,160 | 1,569/2,160 | −13,500 | −968 | −14,468 | −2 | Unknown | CONDITIONAL | Direction reversed in English |
| G24 vs G20 triples vs sentences | 41/56 | 38/56 | −203 | 0 | −203 | +18 | Unknown | INCONCLUSIVE | Different task mix from G1 |
| G3r vs G35 resolve five hops | 5/44 | 31/44 | −6,386 | 0 | −6,386 | +148 | Unknown | CONDITIONAL | Constructed deep references only |
| G71 vs G70 resolve in SDK | 29/44 | 38/44 | −1,301 | 0 | −1,301 | +56 | Unknown | CONDITIONAL | Nine gains, zero losses, 15 structures |
| G72 vs G70 resolve and verbalize | 29/44 | 37/44 | −1,014 | 0 | −1,014 | −193 | Unknown | INCONCLUSIVE | One fewer success than direct triples |

**Check the reversals.** G71 gained 20.45 raw points. The equal-structure
estimate was +19.11 [7.22, 34.44]. No call or tool was removed. G72
briefly led G71 at 20 pairs. R6 cut total tokens 57.4% and calls from
108 to 69, yet 11 unsupported responses remained. Its structure-weighted
gain was +11.17 [1.54, 21.64] across only five clusters. Q4 asked 16
unnecessary questions vs 34 for Q3, with six vs 17 unnecessary personal
requests. The two-turn schema control used 34,624 then 49,317 tokens
across 44 journeys despite an already supplied header.

## Interpretation and feasibility

1. **Graph difficulty.** There is no consistent graph penalty. The [G1 controls](g1-results.md)
   show language reversals, symbol sensitivity and repeat variance.
2. **Format by task.** Triples helped the original room tasks overall.
   The broader G24 panel lost three cases. A unique display description
   is useful only under the app's presentation contract.
3. **Local references.** G71 retained triples, improved success and
   slightly increased median latency. G30 and G3r send identical direct
   inputs yet scored 35 and 31 of 44 on independent calls.
4. **Natural language.** The current comparison provides no advantage
   over resolving alone. Holding the underlying data fixed, the
   [extended grammar](n-counter.md) also exposes text collisions.
5. **100,000 bytes total.** The [existing builds](../../README.md#size-and-latency)
   leave 567 bytes or 9,590 after optimization. Prioritize verified
   references, typed predicates, time and evidence roles. Reuse schema
   labels and existing unit dictionaries. A Rust ID index costs linear
   space and expected linear time with cycle checks. Attribute search
   grows as rows × fields × 2^fields. The [question planner](q.md)
   reached its 1,024-state limit at 128 parity rows. Even 16 bytes per
   state would require 16 KiB of working memory, separate from code.
   These decisions require no new language dictionary when supplied by
   the app. Localized generation needs templates. No incremental binary
   was built, so fit and marginal binary size remain unverified.
6. **Usable before better parsing.** Test app-declared, authorized and
   unambiguous references and exact arithmetic against actual receipts.
   Avoid model-free replies from inferred meanings. At simulated 99%
   precision the [room replay](noise-g1.csv) still adds unsupported claims.
7. **Stop pursuing unconditional shortcuts.** Mean question count alone
   [fails with refusals](q-counter.md), raw uniqueness [fails after display](r-counter.md)
   and [first matching event](p-counter.md) can suppress a necessary read.
   On 50 adversarial bundles P5 made six wrong direct replies out of 44.
   An unqualified claim that any one serialization wins is unsupported.

## Reproduce or resume

Use [setup](README.md) and the recorded SDK source. The four compact
journals retain output, usage, IDs and timings without request bodies
or login data. Regenerate inputs from the fixtures. See [all arms](results/arms.csv),
[paired effects and uncertainty](results/paired.csv), [strata](results/breakdown.csv),
[task metrics](results/metrics.csv), [failures](results/examples.json)
and [repeated schema cost](results/continued.csv). Derived panels reuse
rows and must not be summed. Recompute offline from this directory.

```sh
node study.mjs report results
node format-audit.mjs results
node noise.mjs results/original.jsonl | diff - noise-g1.csv
```

To continue without changing the snapshot, copy results into a fresh
directory outside the checkout, then run `node study.mjs dev DIRECTORY`
with the same model, SDK and fixture revision. The runner skips recorded
IDs. There are 20,654 remaining development jobs and two untouched panels
of 24,600 each. Apply the development gate before reviewing confirmation.
No background worker was left running.
