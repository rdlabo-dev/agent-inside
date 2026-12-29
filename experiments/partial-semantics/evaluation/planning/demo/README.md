# When a valid plan gives the wrong result

First [build the calculator](../README.md#try-it-offline). Run `node demo/demo.mjs` from the planning evaluation directory with Node 24. It prints expected and observed calculations without sending requests. Add `--check` to exit unsuccessfully on a mismatch. The expectations are independent of the executor. They specify the desired behavior, so fixes can turn mismatches into matches.

These examples retain the synthetic output schemas, original rows and normalized saved plans. The changed inputs are offline probes.

| Development example | What to check |
| --- | --- |
| Hotel quote, generation `dR042a`, B5 and B6, repetition 1 | The generated table omits the requested sum. The Oracle sums the three room rates to 57,000 yen and rejects an incomplete quote. |
| Departures, generation `dR050a`, B1, repetition 3 | The original list is correct. The plan silently drops an identical repeat of G04. Changing just the repeated departure time produces an evidence rejection. |
| Suites, use `uR041b`, B4E1, repetition 1 | A new second-place price of 22,190 yen has one winner. At 22,200 two suites compete for that place. A separate probe changes only the price description to per guest. It leaves the numbers unchanged. |

Rejection on an identical duplicate or a consequential tie is a study assumption. Neither request grants a deduplication rule or tiebreak. For the price change, a per-room limit cannot be checked from per-guest rates without another fact or conversion rule. The suite comparison stops at the facts passed to the model.

## When matching words mislead the verifier

Run `node demo/intent.mjs` after both local builds. These extra probes were added after the first comparison controls. They make no service calls.

- `length >= 120` and `NOT(length < 120)` return the same two codes from 119, 120 and 121. C4 accepts the first plan, rejects the equivalent second plan and correctly rejects `length > 120`.
- C5 proposes the same read for an explicit request, a withdrawn request, a sentence to translate and a request conditional on approval. Only the first request calls for an immediate lookup.

Use `--check` to return failure on any remaining discrepancy. The tests illustrate why neither rule should authorize a read or unconditionally discard a plan.

## When a correct value is only an intermediate step

After the local builds, run `node demo/completion.mjs`. This check follows the first model panel's three-read failures. It reuses all 20 join tasks in the [confirmation inputs](../confirmation/README.md). For each, hold the tool definitions, read arguments, observation and short scalar plan fixed. Change only the request.

- When the person asks for the primary or relief assignee's key, returning that key completes the task.
- When they ask for the assigned area, the key is only the first input. The current edition and area still need to be read.

The prototype returns the same key on both sides of all 20 pairs. The simulated plan is correct for every first question and wrong for every second one. These are constructed fixed plans, independent of how often a model would choose them. The receipts prove the values. They cannot establish the requested stopping point. No service or model runs. Use `--check` to make the unresolved discrepancy fail.

## How much was already in the first result?

Run `node demo/observations.mjs`. It holds the service choice and arguments fixed, replays the supplied calculation on the original synthetic observation and checks the [first-read totals](../first-read.csv). For example, on 299 of the 300 eligible Luna SDK trials the initial response requested exactly the required read and the service returned the matching data. Of those, 228 allowed an exact local answer and 71 required a handoff. In 103 of the 228 the original task failed. This is an opportunity count. It assigns no success or time to a hypothetical fallback.

We checked the decoded first call, typed arguments, read, receipt and payload digest in the private run journal. Of 2,400 eligible slots across models and arms, [six](../confirmation/first-misses.json) failed this one-call requirement. Three requested the right source plus an unrelated one, one proposed the right read twice and two asked for the wrong source first. All six eventually obtained the requested observation. In [first-read.csv](../first-read.csv), `missing` means no unique decoded call, including the four multiple-call responses here. `wrong` marks the two single calls to a different source. Every other slot matched its keyed observation on the sole initial proposal. The demo checks the digest of those 100 distinct name, argument and payload triples from the published synthetic data. It relies on the recorded exception list and trial scores. It cannot verify the original model transcripts.
