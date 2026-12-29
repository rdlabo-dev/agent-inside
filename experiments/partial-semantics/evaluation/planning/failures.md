# Where a generated plan failed

[Main findings](README.md) · [Experiment design](methods.md) · [Ten examples you can run](demo/README.md)

## The first call can change before any calculation

The generation screen had 80 questions × 3 repetitions. Every variant used E3 when possible. The task needed a correct, grounded answer. **Fixed** counts only the 144 exact-answer trials. **Screen** includes the other 96 trials and is provisional. Summary latency reconstructs service time for shared requests. [Full rates, language and format slices](outcomes.csv) · [Paired intervals](comparisons.csv) · [Read and computation audit](decisions.csv)

| First model response | Fixed /144 | Screen /240 | Computed | Used | Tokens | Calls | p50 s | New or changed out-of-scope read |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B0 ordinary SDK | 106 | 137 | 0 | 0 | 471,195 | 490 | 4.245 | Reference |
| B1 optional plan in read arguments | 107 | 140 | 16 | 13 | 646,334 | 470 | 4.871 | 14 |
| B2 separate internal tool | 107 | 140 | 0 | 0 | 544,059 | 495 | 4.292 | 10 |
| B3 single JSON envelope in text | 106 | 142 | 2 | 1 | 692,782 | 639 | 6.206 | 0 |
| B4 abbreviated B1 | 106 | 141 | 19 | 14 | 640,429 | 466 | 4.799 | 13 |
| B5 B1 only for list schemas | 105 | 136 | 14 | 14 | 528,757 | 473 | 4.905 | 1 |
| B6 same SDK first call, supplied result plan | 134 | 165 | 169 | 110 | 358,425 | 380 | 3.526 | 0 |

**B6 helped on fixed answers.** It gained 28 and lost zero, a 19.44-point gain [7.58, 33.33] on that subset. Overall tokens fell 23.93%. The 32 unresolved trials per arm had identical answers, receipts and saved observations across B6 and B0. The paired gain remains 28 if identical unresolved outcomes receive identical judgments. The unrestricted [bounds](sensitivity.csv) include zero. The gain does not establish that the parser or a model can supply those facts.

**The initial read alone does not explain the gap.** On 123 fixed trials with one required read and an available translation, B4 chose a correct first call on all 123. Replacing just its plan with the supplied one on that exact observation yielded 111 correct direct answers, no incorrect direct answers and 12 abstentions. It could compute the requested answer on 29 failed trials. The [same-observation comparison](first-read.csv) makes no claim about a later model response.

**All five generated representations increased tokens.** In B2 only two initial plans reached a read and neither one computed. B3's five extra screen passes occurred on clarifications. Its time and cost rose 46.22% and 47.03%. B4 produced more bound proposals but changed the specific out-of-scope read on 13 trials. Twelve were already affected in B0. One new trial was affected and nine cleared, so the total actually fell from 34 to 26. No out-of-scope B4 read returned a matching value in this generation panel. B5 added 12.22% in tokens while losing one fixed success. No generated approach qualifies for adoption.

### A parsing confound in B3

The login relay did not expose constrained native structured output. B3 asked for one JSON object in text, with the available tools in the instruction. The measured adapter joined all visible text chunks. It fell back to a charged ordinary generation on 151/240 generation trials and 98/180 use trials. Of these, 116 and 77 included both intermediate and final messages. In generation, 80 trials proposed a matching first call immediately and another 118 did so only after recovery. Do not attribute every invalid envelope to the model.

An [offline sensitivity check](phase-check.csv) took only the final message. Accepted envelopes changed from 89 to 115 in generation and from 82 to 85 in use. This recovered 54 and 27 while losing 28 and 24 with empty final text. Among recovered plans on matching, already observed reads, 14/14 and 4/4 failed syntax or schema. Computable plans on these reads stayed at two per panel. We cannot infer how unobserved turns, cost or latency would have changed. Native constrained output remains untested.

## Is using the plan better than merely requesting it?

The second panel has 60 different questions × 3 repetitions. Within each encoding E0 through E4 have identical initial serialized requests, replies, first proposals and first observations. The SDK control scores 103/180 on the screen, with 63 confirmed and 40 pending. It consumes 368,131 tokens in 365 calls at 4.236 s median.

| Use of the same plan | B3 screen | B3 tokens | B4 screen | B4 tokens | B4 calls | B4 p50 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| E0 discard | 100 | 527,228 | 101 | 513,381 | 369 | 5.054 |
| E1 append computed facts | 100 | 527,262 | 101 | 513,614 | 368 | 5.035 |
| E2 show facts and evidence | 100 | 527,134 | 100 | 512,387 | 369 | 5.036 |
| E3 direct fixed response | 100 | 525,586 | 100 | 504,011 | 357 | 5.021 |
| E4 insert facts into model prose | 100 | 525,586 | 98 | 502,840 | 358 | 5.020 |

- **E0 isolates the cost of requesting a plan.** B3 already had a wrong-argument read on a previously clean trial. In B4 six trials newly acquired an out-of-scope read and two changed an existing one. Three newly retrieved unnecessary values were saved. Two appeared as matching strings in the answers. Those changes persist with E3.
- **E3 did too little.** Relative to its own E0, B3 saved 1,642 tokens and changed no screen pass. B4 saved 9,370 tokens (1.83%) and lost one success on `dK032a`, repetition 2. It stopped before the required second lookup. All unresolved outcomes matched their respective E0 traces. On `dD040a`, repetition 1, B4 directly returned a past observation when the request required a current one. A valid calculation on the wrong source can make the wrong answer final.
- **E4 has little evidence.** B4 used 12 plans in E4. Only four went beyond E3's eight direct answers. E4 uses placeholders only on a nonempty list of model-rendered items. Placeholder order cannot verify a claim in the surrounding prose. We cannot certify the explanations. B3 had no additional E4 opportunity. E2 used a description of the displayed view when the definition was present. There was too little coverage to isolate the effect of matching the description. These tests do not establish the performance of an on-demand reference store.
- **Selection is diagnostic.** Only B3 survived the first veto. The [diagnostic fallback](methods.md) therefore used the highest remaining pass count, B4 at 141/240. B2 was cheaper but had 140 passes. B3 and B4 both failed the next veto. B4E3 was within one percentage point of the best E1–E4 screen and cost the fewest tokens per screen pass in that band. We retained that fixed encoding to measure the size and verifier effects. In the CSV files `Best` means this locked comparison arm.

## Is the calculation right when the data change?

[Per-arm replay](replay.csv) · [Mutations by family](probes.csv) · [Worked failures](demo/README.md)

Freeze a plan before seeing any rows. For one-read questions, require the correct recorded read, typed arguments and matching observation hash. Hold the request stable. Compare independently computed values, selected evidence, order, required abstention and rendering. A missing or malformed plan cannot count as a successful calculation. Replaying E0–E4 does not give five independent samples.

| Generation stage, B1–B5 | Trials |
| --- | ---: |
| Eligible for a one-read calculation | 915 |
| Matching saved plan and correct single-read trace | 552 |
| Syntax failed | 229 |
| Schema failed after syntax passed | 277 |
| Compatible | 46 |
| Correct on original data | 42 |
| Correct on original and all applicable in-contract changes | 38 |
| Supplied plan passing the same suite on those 46 opportunities | 45 |

The compatible plans covered 17 of 61 eligible questions. Overall, just 38/915 eligible trials demonstrated a passing generated calculation. The supplied plan passed on 316 of the same 552 matched traces. On the 40 matched applications actually used, three generated plans returned room rows without computing the requested sum, two applications had a latent duplicate-handling error, and one more rendered extra columns. The last two duplicate failures came from the same serialized plan. Two B4 applications outside this one-read suite answered with a reference before looking up the requested fact. The [first-decision audit](decisions.csv) separately includes plans followed by more calls. A coherent single-read trace is a narrower denominator.

We changed boundary values and row order, introduced ties, empty and nonmatching results, nulls, incomplete pages, duplicate or conflicting IDs, failed reads and instruction-like data. We also tested numeric type changes, nested names and changed measurement declarations where applicable. We kept the malformed-input and changed-definition probes separate. The original calculator can silently use ID order when no tie policy was given. On 61 ideal observations the supplied plan passed 61 originals, 37 full suites and 57 suites if unstated ties were excluded. These results depend on requiring abstention for a consequential unstated tie or duplicate. Generated-plan coverage of some probes was zero. For instance, no compatible generation plan faced a real 120 threshold or a cm-to-mm change. Do not generalize the separate controls to those tasks.

## Would filling missing metadata help?

Two **post hoc**, offline checks use only observed reads. Neither assigns credit for an unseen continuation.

1. [Layout defaults](layout.csv) preserve explicit choices. Of 107 B4 plans with matching fixed table reads, 96 lacked at least one of the list key, completeness flag and row identifier. Accepting a nested single sort changed no correct direct answer. Adding missing keys with unique structural candidates raised correct/wrong direct replies from 1/0 to 12/3. Supplying missing layout keys from a correct declaration instead yielded 15/6. Also setting the identifier-only projection for ID requests yielded 25/7. Relaxing validation would have silently introduced errors.
2. [Component substitutions](components.csv) replace entire groups, including explicit errors, with trusted annotations. With the same 107 B4 proposals only one met the entire data suite and rendering requirement. Replacing just the layout produced 25 passes, plus six direct failures on the original inputs. Replacing just the predicate yielded two, the order one, the reduction one and the presentation six. Replacing all five yielded 95. Omitting layout from that full replacement left nine. Some passes require declining rather than returning a value. The result measures the value of a correct contract under this representation. It cannot prove a unique JSON array or Boolean means the requested collection or completeness.

**Other reasons for rejection.** Synthetic controls exposed a Boolean with unrelated meaning being accepted as a completeness flag, a compound unit such as cm/s being treated as cm and a mixed logical condition declining when a null was immaterial. Integer arithmetic also declined a mean of 1.5 cm before an exact conversion to 15 mm. The [prototype](prototype/executor.mjs) preserves these experimental limits. It is isolated from app execution. Applications must supply their own trusted completeness, measurement, identity, disclosure and tie rules before relying on an answer.
