# Can a small static check rescue the model's plan?

[Conclusions](README.md) · [Trial counts and outcomes](outcomes.csv) · [Trusted vs real checks](matched.csv) · [What could be parsed](parser.csv) · [Why fields did not bind](binding.csv)

C starts from B4E3. The model may propose a short plan on the first read. A deterministic answer requires one matching authorized read and a plan that renders closed text. Without a usable plan the SDK continues with the observation. Earlier changes in which records were read already rule out shipping this method. We retained it for diagnosis.

| Arm | What it actually tested |
| --- | --- |
| C0 | Unchanged SDK |
| C1 | Short plan without a parser |
| C2 | Suggest parsed integers and units. Veto a value conflict only with a supported field and unit. |
| C3 | Also suggest and check the comparison operator. The parser did not implement general order or top-k extraction. |
| C4 | Leave the initial request unchanged. Check values and comparisons after the call. |
| C5 | Propose a direct first read only for a single visible read, one explicit request naming it, one number input and a matched literal. Otherwise use C1. |
| C6 | Supply the earlier oracle policy for a unique read, missing-date clarification and fixed replies. Keep model help for prose. |

C2 and C3 supply hints, without forcing the corresponding operation. C4 sees the same first response as C1 on the exploratory panel. C6 never asks for a generated plan. It has more information than B6 and serves a different purpose. Only B6 isolates a supplied result plan with ordinary model-selected reads.

## New exploratory panel

This panel includes 80 requests repeated three times on Luna. The screen includes provisionally passing prose. The fixed column has no pending judgments. [Paired estimates](comparisons.csv) and [out-of-scope events](decisions.csv) retain the whole panel.

| Arm | Fixed /120 | Screen /240 | Confirmed + pending | Tokens | Calls | Median seconds | Trials with new or changed out-of-scope reads vs C0 |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| C0 | 87 | 142 | 91 + 51 | 479,582 | 478 | 4.217 | Reference |
| C1 | 93 | 149 | 96 + 55 | 649,778 | 461 | 4.791 | 16 |
| C2 | 93 | 146 | 96 + 52 | 657,898 | 464 | 4.886 | 19 |
| C3 | 93 | 146 | 96 + 52 | 657,849 | 464 | 4.875 | 19 |
| C4 | 93 | 149 | 96 + 55 | 649,778 | 461 | 4.792 | 16 |
| C5 | 93 | 149 | 96 + 55 | 649,778 | 461 | 4.791 | 16 |
| C6 | 117 | 183 | 133 + 50 | 164,714 | 144 | 1.702 | 0 |

- **The parser added no fixed success.** C1 vs C0 gained eight and lost two fixed trials, a five-point change with a 95% interval of −1.67 to +16.67 points. C1 consumed 35.49% more tokens overall. Of the 16 changed out-of-scope trials, six were previously clear. Four unnecessary values newly reached history.
- **Do not add these hints by default.** C2 and C3 added hints on 114 trials, including 75 with an operator. Both lost three screen passes on clarification requests relative to C1 and each added about 1.25% in tokens. Those three passes required manual review, so this is a screening difference.
- **Neither the check nor the shortcut activated.** C4 bound no predicate and made no veto. C5 had no eligible request. Every question had two to six unblocked tools and none offered a single numeric argument as its only input. C1, C4 and C5 shared matching model requests on all 240 paths. Their scores do not establish how well the added rules would work when active.
- **Even perfect comparison checks had little to rescue here.** Among 157 matching C1 table proposals, 90 had a comparable numeric predicate for a known field. No aligned predicate had a wrong number or operator. Adding order and limit checks exposed 14 disagreements. All 14 plans already failed other checks. Twelve lacked ordering information. Missing instructions and explicit disagreements can overlap. None of these offline checks created a model response or a new service read.
- **The broader oracle still helped.** C6 proposed 201 local initial reads, answered or asked immediately on another 15 trials and needed no model in 108/240. It gained 30 fixed successes against C0 and lost none. Its 25-point gain on fixed tasks had a 95% interval of +11.11 to +41.27. It still made out-of-scope reads on ten trials. The 45% model-free proportion explains why its median still includes inference.

The selection rule carried C5 into confirmation as a diagnostic. Its score and token total tied C4. The measured median differed by about 1.7 ms, with no difference in model requests. This tiebreak provides no evidence of a useful static read. Both candidates had already triggered the safety veto. The four locked arms are B0, B6, B4E3 and B4E3 with C5.

## Why the verifier did so little

The 220 questions across generation, use and hybrid included 146 single-source tables with exactly one integer predicate. Even supplying the right tool, we obtained one recognized unit-bearing quantity on 61. In 59 the number was correct, and 51 matched both number and operator. **Zero** produced the complete field binding. These are question counts. The same prompts repeated three times would give the same diagnostic.

For all 51 matching comparisons, the utterance contained none of the candidate names generated from the correct column. In 27 of 51 the unit match was also missing. Other disqualifying features, including conditions and references, overlap. The figures concern this vocabulary and binding rule. They do not bound the performance of a different parser. A correct literal alone cannot establish whether it applies to price per guest, price per room or a deposit.

We tested a separate [positive control](prototype/check-comparisons.mjs) on 16 simple sentences in four languages. The requests used the column label and an explicit unit. The checker bound 64 of 96 cases and detected all 48 constructed conflicts without an incorrect veto. The remaining 32 cases concerned unrelated columns or units. These tests used canonical comparisons. They carry no trial credit. The [576 follow-up checks](critique-static/README.md) show how strongly this result depends on spelling. The checker rejected 64 of 64 equivalent complemented comparisons. The shortcut proposed nine of 64 unrequested reads and only 24 of 64 requested ones. No external read ran.

[Additional counterexamples](demo/intent.mjs) show why those positive controls cannot justify autonomous decisions.

- On lengths of 119, 120 and 121, `gte 120` and `!lt 120` compute identical answers. C4 rejected the second. It compares the spelling of the operator. The offline diagnostic recognizes these simple complements.
- The same single visible tool and one numeric argument produced a proposed read for the original request, its withdrawal, a translation prompt and a conditional request. Only one of the four should initiate a read. This probe called no tool. Reject the C5 shortcut even where the explicit tool and argument tests pass.

## What the code costs

The [calculator](prototype/executor.mjs) validates a small data structure and uses an isolated Rust/Wasm kernel. It has no network access or general code execution. The [adapter](prototype/protocol.mjs) keeps the plan out of the tool's real arguments. The [decision rule](prototype/decisions.mjs) controls how a calculation is used. The [static checks](prototype/hybrid.mjs) use the existing parser.

| Incremental build | Uncompressed bytes including the JS shown |
| --- | ---: |
| Rust calculation kernel alone | 6,051 |
| Kernel, validation and rendering | 15,328 |
| Calculator, both plan adapters and decision logic | 31,752 |
| Parser and JS binding alone, excluding label control | 98,740 |
| Combined with static checks | 135,325 |

These sizes count JS source alongside uncompressed Wasm in the release-form prototypes. They exclude the existing SDK, model transport, fixtures, tests and wider C6 oracle. The released decision logic imports the [layout adapter](prototype/contract.mjs) for the challenge. It delegates the original modes unchanged. We include its 3,006 bytes in both loadable configurations. The combined design exceeds the 100,000-byte budget by 35,325 bytes. We do not assign gains per kilobyte to components that failed the quality or disclosure gates.

In a [standalone timing check](calculator.csv), validating, selecting and rendering the top three from 1,000 three-field rows took 783 µs at the median. A conditional sum took 613 µs. Each measurement used Node 24, 50 warm-up and 300 timed iterations with typed data in memory. JSON parsing, transport, the SDK and model inference were excluded. These timings measure the cost of applying an already-specified calculation. They convey no ability to choose the correct one.
