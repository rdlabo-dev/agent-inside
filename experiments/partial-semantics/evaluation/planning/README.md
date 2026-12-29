# Which work should the harness take over?

**A correct calculation helped after the model chose the read. Generating a general plan on the first call did not deliver the same benefit.** In the independent confirmation, Luna could often retrieve the right data. It struggled to rank those records and count them after a correction. Terra already passed every fixed task. Both models used about 21% fewer tokens over the whole study panel when we supplied the processing rules.

A [separate challenge with 128 new questions](challenges.md) changed the conclusion for **declared tables with short answers**. On Luna a compact table plan improved 211 to 279 passes out of 384, with 38.5% fewer tokens and a 23.5% shorter median. It also made 45 reads after 48 withdrawals, lost four passes on small tables and increased p95. On Terra, offering a full plan only on list tools improved 292 to 384 passes and cut tokens by 48.0%. That secondary result warrants a repeat outside this narrow task family.

These are research prototypes on synthetic services. No change to the SDK, prompts in released packages, permissions, approvals or real data. No external benchmark tasks were used. The [original oracle study](../oracle/README.md) also supplied routing information. Here we isolate what happens **after a model-selected read**.

The [combined Japanese and English study](../synthesis/README.md) tests declared plans alongside reversible row packing and field labels. Its [budget audit](../synthesis/limit.md) also checks the effect of the five-request guard used here.

## What changed for the same user request?

Suppose a researcher asks for the codes of the three exposures outside a time range, ordered by reference duration. The SDK normally gives the returned rows to the model. An app with a trusted calculation can instead check the actual receipt, require a complete page, filter one column, rank another, apply the requested tiebreak and return just the three codes. If the user also asks why, the codes alone cannot complete the request.

| Path | Who chooses the read and arguments? | Who specifies the calculation? | What can end the turn? |
| --- | --- | --- | --- |
| SDK (B0) | Model | Model after seeing the data | Model response |
| Short (B4E3) | Model | Same initial generation, optional short plan per tool | Local answer on a usable plan, otherwise the model |
| Hybrid (C5) | Static rule when eligible, otherwise Short | Same as Short | Same as Short |
| Supplied (B6) | Model | Human annotation of the request, field roles and reply contract | Local answer if possible, otherwise the model |

The Supplied arm has no result rows or answer IDs in advance. It has the correct interpretation, including the relevant source for a calculation. It cannot repair a wrong initial call. An executable calculation can still be the wrong operation for the user.

## Independent confirmation

Each model received 200 previously unused questions in four languages, three times per path. The table separates exact results on the 120 fixed-answer questions from costs over **all 200**. We counted failures, fallbacks and retries. No responses were shared across these paths.

| Model | Path | Fixed task passes /360 | Calls /600 trials | Total tokens | Median s | p95 s |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Luna | SDK | 220 | 1,391 | 1,667,102 | 4.55 | 31.37 |
| Luna | Short | 173 | 1,192 | 1,962,835 | 5.24 | 31.10 |
| Luna | Hybrid | 180 | 1,193 | 1,972,931 | 5.06 | 30.81 |
| Luna | Supplied | 325 | 1,113 | 1,307,029 | 3.98 | 28.39 |
| Terra | SDK | 360 | 1,224 | 1,435,872 | 5.95 | 27.57 |
| Terra | Short | 360 | 1,091 | 1,743,957 | 6.20 | 29.85 |
| Terra | Hybrid | 360 | 1,089 | 1,750,481 | 6.20 | 28.88 |
| Terra | Supplied | 360 | 992 | 1,131,792 | 4.95 | 27.72 |

- **The main test failed.** Short needed to recover over half the benefit of Supplied on Luna. On fixed tasks it gained 25 passes and lost 72 against the SDK. Supplied gained 110 and lost five. The difference from halfway was −27.64 points (paired 95% interval −35.83 to −19.86). The full screen also missed the target, with unresolved judgments allowing a range of −32.83 to +0.50 points. We have no fully graded free-text accuracy.
- **Much of the opportunity followed a successful read.** On the SDK's own first observations, a supplied calculation could have answered 103 of Luna's failed fixed trials. Run the [same-observation check](demo/README.md#how-much-was-already-in-the-first-result) to separate this replay from the independently sampled live paths.
- **Good local results can coexist with worse tasks.** On Luna, Short increased overall time and tokens. On one-field lookups it kept 60/60 passes and reduced the median 45.8%. On a three-read chain it returned the intermediate person key 48 times. Removing every chain left 161/300 fixed passes for both paths, with 21.8% more tokens for Short. Terra Short gave the right codes alone on 39 requests for a note with a source.
- **Fewer total mistakes do not imply safer access.** Luna Supplied had 28 trials with out-of-scope reads vs 32 for the SDK. Thirteen were newly affected and one changed while already affected. Random variation can change a read under identical prompts too. No actual write occurred. A task failure, a declined calculation and a transport retry are counted separately.

See [all paired changes, access signals and timing sensitivities](confirmation.md), [unresolved outcomes](sensitivity.csv) and the [separate fixed-table challenge](challenges.md).

## What to keep, reject or leave open

| Question | Evidence and decision |
| --- | --- |
| A. Is one extracted fact enough? | [All 65,536 masks on 400 known questions](ablation/README.md) required 5–8 channels for a correct local first read and 7–13 for a correct local conclusion in this policy. No isolated addition activated a stage. Dependencies prevented identification of some individual effects. No universal parser precision target follows. |
| Can the host carry IDs between tools? | Correct bindings improved a separate chain replay from 174/180 to 180/180. All 144 executed incorrect bindings retrieved unnecessary values. **Reject automatic execution from a guessed mapping.** |
| B. Should every tool ask for a plan? | [All five generation variants](failures.md) added tokens in exploration. Discarding every plan still changed some reads. [None of 72 size cells or 18 follow-ups](sizes.md) saved tokens with the short schema. Reject it as a default. Native constrained output remains untested. |
| C. Can the existing parser prevent mistakes? | [The verifier](hybrid.md) bound 0/146 eligible fields. C5 never activated in confirmation. [576 additional controls](critique-static/README.md) exposed false vetoes and unrequested reads. Do not use either rule for authorization or cancellation. |
| Can stricter checks hide a useful calculation? | [Nullable operands](critique-ranges/README.md) exposed false refusals in a supplied plan. Short-circuiting restored all 160 supplied data suites but enabled three new wrong computations on perturbed Luna plans. Verify the meaning as well as the data type. |
| Is a 100 KB parser required? | The kernel plus validation and rendering used 15,328 uncompressed bytes. Including both plan adapters and decisions used 31,752. [Adding the parser and verifier](hybrid.md) brought the total to 135,325. The larger combination earned no adoption case. |

**Design implication.** Let the app own the meaning of its fields, complete-result guarantees and access policy. Keep arithmetic and sorting local when the intended operation is known. Check that the evidence covers the entire request and that the requested reply can be expressed before stopping. Leave the model in charge of uncertain interpretation and explanation. The experiments have yet to establish a general, reliable way to recognize that stopping point.

## Try it offline

From the repository root with Node 24.17 or newer, start with the measured results and frozen inputs. These checks require no credentials, packages or network.

```sh
cd experiments/partial-semantics/evaluation/planning
node summarize.mjs
node commitments/check.mjs
node confirmation/check.mjs
node counterpanel/check.mjs
node --test ablation/prototype.test.mjs
node ablation/reproduce.mjs --check
```

For the executable examples, install Rust 1.100.1 with `wasm32-unknown-unknown` first. Continue from this directory.

```sh
(cd ../.. && node build.mjs)
node prototype/build.mjs
node demo/observations.mjs
node demo/demo.mjs
node demo/intent.mjs
node demo/completion.mjs
node prototype/check-comparisons.mjs
node counterpanel/check-transfer.mjs
node counterpanel/resize.mjs
node critique-ranges/run.mjs
node critique-ranges/check-nulls.mjs
node critique-static/challenge.mjs
```

The [counterexamples](demo/README.md) intentionally expose discrepancies. The build runs the prototype's contract tests. The optional null comparison uses Git to apply a patch in a temporary directory. [Methods](methods.md) specify the selection rule, timing, uncertainty and ungraded cases. The [data guide](data.md) describes the redacted per-question rows and how to verify the intervals with NumPy 2.3.5. Private model transport and raw transcripts are excluded. These commands cannot regenerate the live samples.
