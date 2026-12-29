# Can we answer before every room reports back?

See also [eight follow-up oracle experiments and rejected alternatives](decisions.md).
See also [V1–V8 similarity oracles and counterexamples](vectors/README.md).
See also [decision timing, recovery and schema compilation](../control/README.md).

One booked room disproves “Are all rooms available?” even if two rooms have
unknown status. The same evidence leaves “Is exactly one available?” open.
This isolated synthetic study changes neither the SDK nor app workflows.
It reads no private data and cannot call tools or take actions.

From this directory with Node 22 or 24, run

```sh
node --test probe.test.mjs
node probe.mjs | diff - results.json
node probe.mjs audit > audit.jsonl
```

The audit retains each question, states (1 available, 0 booked, ? unknown),
interpretation where supported, reference answer, prediction and outcome.
Recompute it to inspect every rejection. [Counts](results.json) were
generated with Node 24.24.0.

## What worked and what failed offline

The universe is exactly A, B and C at one instant. For each of four
languages (en, ja, es, zh), four operators (all, some, none, exactly one)
and two phrasings, enumerate all 27 status patterns. This yields 864 rows
but only 108 operator/status combinations. The reference fills every
unknown both ways and checks whether truth changes. There are 568 definite
answers and 296 genuinely unresolved ones. Counts repeat translations and
paraphrases, so they cannot establish language parity or real-world accuracy.

### Given the operator

| Rule | Right T/F | Wrong T/F on settled cases | Unnecessary holds | Right U | Unsupported assertions |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wait for every status | 256 | 0 | 312 | 296 | 0 |
| Count unknown as booked | 568 | 0 | 0 | 0 | 296 |
| Bound the possible count | 568 | 0 | 0 | 296 | 0 |

The minimum is the observed available count. The maximum adds every unknown.
For exactly one, reject the proposition when the interval excludes 1,
accept only [1,1], and otherwise return U. This settles 24 extra rows for
exactly one and 96 each for all, some and none. That is 39 extra decisions
per 108 combinations. This is an exhaustive correctness check for the
toy domain. No service calls were timed or saved in this run. A changing
snapshot, different denominator or incomplete room inventory invalidates
these assumptions. Never infer permission to act from an answer.

Reject both blanket waiting and treating missing as booked for this task.
Keep the bounds as an oracle candidate. Next measure reads actually avoided
when the host can supply one consistent snapshot incrementally.

### Without the operator

Add eight unsupported questions (an exception and a second time per language)
over the same 27 patterns. The probe must hand off the entire request if it
cannot cover it. A handoff differs from U, which means the question was
understood and the data did not settle it.

| Matcher + bounds | Right T/F | Right U | Missed T/F | Missed U | Correct handoffs | Unsafe accepts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Exact first form | 284 | 148 | 284 | 148 | 216 | 0 |
| Exact both forms | 568 | 296 | 0 | 0 | 216 | 0 |
| Substring both forms | 568 | 296 | 0 | 0 | 54 | 162 |

Both expanded matchers see every supported wording by construction.
Exact matching is a memorization control. Reject substring expansion.
It swallowed six of eight unsupported wordings, including all four
follow-ups and the Japanese and Chinese exceptions. For A booked and B/C
free, “A以外は全室空いていますか？” contains a complete familiar question
whose answer is the opposite of the requested one. Unsafe acceptance
counts even if the answer happens to match. These numbers do not measure
the existing parser. Hold out independent paraphrases before adopting a rule.

## Is prose easier or are references expensive?

The [earlier F comparison](../live.md) changed the amount of context and
availability of definitions. It cannot isolate a format effect.
[AMR prompting](https://arxiv.org/abs/2405.01502),
[graph encoding](https://arxiv.org/abs/2310.04560) and
[edge order](https://arxiv.org/abs/2402.07140) motivate separate controls.

```sh
node probe.mjs export > prompts.jsonl
node probe.mjs score responses.jsonl
```

**Pending model evaluation.** No model endpoint or credentials were available.
Export creates 4,320 blinded id/input pairs in deterministic hash order.
Use a fresh context per input. Freeze the provider, model version, sampling,
retries and deadline before starting. Preserve raw responses and failures.
Supply one JSON record per line, for example

```json
{"id":"<exported id>","answer":"U","inputTokens":101,"outputTokens":1,"ms":380}
```

Use actual usage including retries. Leave absent runs missing. Invalid
answers remain invalid. Score each repeat separately. Report missing and
invalid counts, settled errors, overclaims, unnecessary holds, total input
plus output and latency per condition. The scorer sums measured milliseconds
and token counts by group. Keep per-request rows for latency percentiles.

Each language has 27 patterns × five questions × eight views. Cross prose
vs triples, names vs aliases, and original vs reversed status order.
All views include the same name map, instructions and facts. Four questions
are invariant to room identity. The fifth asks whether A is free and B
booked, so resolving names matters. Compare the alias penalty on the fifth
against the four controls, then inspect paired order flips. An alias penalty
confined to binding would support resolving references locally. A persistent
format gap with direct names warrants testing lexical familiarity and length.
These are shallow graphs. The English instruction, fixed aliases, different
string lengths and template phrasing remain confounds. Reversal is a no-op
for symmetric status sequences. Do not infer a universal prose preference.

## Other candidates beyond the [24 operations](../oracle/hypotheses.md)

These are proposed transfers from NLP, with rejection tests. No cited paper
establishes a gain for this harness.

| Approach | Local experiment | Reject if |
| --- | --- | --- |
| [Negation focus](https://aclanthology.org/L14-1606/) and [natural logic](https://aclanthology.org/W09-3714/) | Contrast “not all” with “none” on mixed states. Test exceptions before matching a clause. | A change of scope leaves the same unsupported claim. |
| [Semantic roles](https://aclanthology.org/D15-1076/) | In transfer receipts, swap sender and recipient with amounts fixed. Bind who paid whom before rendering. | Reversing roles preserves the direction of payment. |
| [False presuppositions](https://aclanthology.org/2023.acl-long.583/) | For “Why was it cancelled?”, require evidence of cancellation first. Separate active from unknown. | Missing history becomes proof of an event or its absence. |
| [Ellipsis](https://aclanthology.org/C90-3033/) and [discourse questions](https://aclanthology.org/2024.emnlp-main.76/) | Resolve “and tomorrow?” against the last open question, testing intervening topic changes. | An old predicate silently crosses a topic boundary. |
| [Referring expressions](https://aclanthology.org/C92-1038/) | Choose a short set of disclosed attributes distinguishing one of several identically named branches. | Two candidates still match, or a hidden attribute is needed. |
| [Clarification](https://aclanthology.org/2021.emnlp-main.44/) | Select a question splitting possible answers, including cases where many records imply the same answer. | It adds turns or collects an irrelevant personal detail. |
| [Canonical utterances](https://aclanthology.org/D17-1127/) | Reuse source spans to verbalize a resolved relation in the user's language. | A condition, qualifier or source disappears in a round trip. |

Use [contrast sets](https://aclanthology.org/2020.findings-emnlp.117/) with
one change per pair. Retain failed variants and disaggregate by language,
unseen wording and task. Compare full-turn accuracy, all tokens and elapsed
time before recommending any runtime change.
