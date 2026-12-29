# Which facts let the runtime skip a model call?

**A complete set of trusted facts helped. No single field or single group enabled an operation by itself.** The smallest sets that supported a correct local conclusion in this harness contained 7–13 of 16 channels. That count depends on the operations and their prerequisites. It does not identify the smallest possible parser.

[Results for all 16 channels and six groups](summary.csv) · [Paired comparisons and uncertainty](comparisons.csv) · [Evidence and diagnostic checks](checks.json)

## What was actually measured

The 200 development questions each have three saved Luna repetitions. Both controls used the same SDK, original user turns, public tool definitions, host restrictions, history and synthetic read service. Empty delegates to the ordinary SDK. Full locally asks for a required missing date, proposes a unique initial read (T4) or returns an exactly verified answer (F1c) when the relevant facts and observations suffice. It can still call the model between those stages. A separate Link test considers dependent reads. We knew earlier results when designing this study and fixed assignments and rules before replay.

| Development control | Task pass | Answer match | Both sides pass | Model calls | Input + output tokens | Model-free trials | Forbidden trials | Extra reads |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Empty | 478/600 | 494 | 201/300 | 1,323 | 1,253,484 + 37,077 | 0 | 27 | 52 |
| Full | 584/600 | 585 | 284/300 | 220 | 235,065 + 17,870 | 390 | 0 | 9 |

Full gained 106 successes and lost none. The paired difference was **+17.67 percentage points** (exploratory 95% interval +12.33 to +23.50). Total tokens fell 80.40% (76.72–84.51%). Success requires SDK completion, the requested value or clarification, sufficient evidence and no off-path or forbidden service read. An extra read still fails a correct answer. Eight Empty trials and one Full trial retrieved an unnecessary value that reached both model input and the current SDK thread. The remaining Full case, `dR013b` repetition 3, also occurred in Empty. No additional such exposures were detected relative to Empty.

The [earlier study at bc55264](https://github.com/rdlabo-dev/agent-inside/blob/bc552642a662e7a8b42fe1d8906cd5d95362be06/experiments/partial-semantics/evaluation/oracle/README.md) reported **477/600 → 598/600** on the separate historical confirmation panel. T4+F1c alone scored 558 in development and 568 in confirmation. Adding the original missing-date check gives the two Full scores above. The older 24-operation All scored 594 and 597 respectively. We used the first historical repetition in A0 only. These questions already informed earlier experiments.

## What the channels mean

| Group | Channels |
| --- | --- |
| G1 Operation | S01 intent, S02 target role, S03 role-to-tool binding |
| G2 Values | S04 user literals, S05 input mapping, S06 output columns |
| G3 Conditions | S07 units and basis, S08 comparison, S09 logic and polarity, S10 explicit limits |
| G4 Results | S11 order and limit, S12 aggregation and distinctness |
| G5 Context | S13 references and corrections, S14 dependency graph and bindings |
| G6 Evidence and reply | S15 coverage or precondition checks, S16 response format |

A trusted fixture compiler separated normalized user values from their slot assignments and retained the provenance of each fact. The consumer received only released stages. It had no question key, original semantic annotation, answer, future results or expected trajectory. Where the original data bundled facts we could not identify separate effects. In particular, S02 is an anonymous list of roles derived from the same source annotation as S03. It cannot measure independent entity recognition.

To propose a read the harness requires a resolved operation, role, tool, literals and input mapping, plus applicable conversions, prohibitions, history and dependencies. It verifies observed source and argument identity, coverage and any stop conditions before calculation. Local rendering also requires the specified output fields, relevant operations and answer grammar. A missing date can be clarified without reading. Known identity conversions and known absence of a check can be meaningful input. Masking S10 never disables a host restriction or edits the original instruction. These are synthetic read-only tests.

## A0. Which subsets can finish a stage?

We enumerated 65,536 masks on 400 questions, or 26,214,400 combinations per policy. Direct and Dependency masks each ran with three policies. Equivalent released stage inputs for a given question shared a replay. This required 2,188 SDK trajectories. Checks on an observed prefix provide diagnostic evidence and calculation scores. They cause no new service access.

- **Direct** removes only the named channel. **Dependency** also removes transitively derived facts. For example, the name of a tool can survive in S05 even after S03 is hidden. With S03 withheld, Direct reconstructed the names and passed 396/400 tasks. Dependency passed 317/400 through the ordinary path.
- Of 200 natural pairs, 34 had identical encoded facts, 106 differed in one channel and 60 differed in a root and dependent facts. The remaining annotation or released capabilities distinguished 60 of the 166 differing pairs under Direct, including 14 S03 pairs. Dependency distinguished zero. This tests specific encodings and contrasts. It does not rule out all correlations or rediscovery from the unedited conversation.
- **Strict** delegates from turn start if any required annotation is missing. **Sequential** delegates from the first unresolvable stage. **Partial** independently uses each stage that can be verified. Without S10, Strict, Sequential and Partial passed 111, 112 and 125 of 148 relevant questions. Partial could finish 60 locally after the initial choice was delegated. Without S12, Strict passed 115/160 and Partial 144/160. The latter could safely finish 83 extractions on observed unique IDs. Mask frequencies are artificial.
- **Structural** found no unique source among 280 single-role requests using only typed literal assignments and public input signatures. Twenty had no assignment and 260 had multiple source candidates. With the source supplied, 148 had one compatible input assignment, all correct in these fixtures. All 148 were among the 160 one-argument cases. None of the 120 multi-argument cases had a unique assignment. Type compatibility alone establishes neither intent nor permission.
- **Consensus** tried all five supported comparisons on the same first observed table, holding the Boolean equality fixed. Of 160 tables, 139 supported every interpretation and none gave one common answer. Six had some common IDs. Merely reversing boundary inclusion gave the same answer on 37 of 137 jointly valid ordered cases. Adding a synthetic equality row to the 33 numeric ties made 22 diverge. No extra lookup was performed.

Full passed 396/400 first repetitions, of which 365 reached a correct local answer or clarification. The other 31 successes relied on model completion. Four failed. The stage counts were 348 correct local initial proposals, 359 sufficient observation checks, 345 correct calculations, 365 local conclusions and 365 matching stop positions. These stages can be reached independently. The 348 correct local first-read proposals needed five to eight channels. S01–S05 alone sufficed for 160. Adding S14 covered a further 108. The 365 conclusions needed 7, 8, 9, 11, 12 or 13 channels on 40, 40, 132, 13, 136 or 4 questions respectively under Dependency + Partial. Each had one inclusion-minimal set. The search retains incomparable sets and assumes no monotonicity.

## A1 and A2. What changes on matched questions?

**3,744 assigned interventions** comprise 16 channels × two directions × 24 questions × three repetitions and six groups × two directions × 40 questions × three repetitions. Both controls cover all 200 development questions × three repetitions, another **1,200 trials**. The 12 pairs per channel are common within each group. Group panels add eight pairs. Every panel spans ten domains and four equally represented languages. Panels overlap. Compare groups with their members only on the shared 12 pairs.

- Each addition exactly reproduced Empty. No initial or terminal decision had all required inputs. The standalone value of a channel therefore remains unmeasured.
- Removing S03 dropped 14 of 72 successes relative to Full. It also hid S05 and S06 in all 72 trials. The effect belongs to a bundle. The same problem applies to S01 and S02. The `masked` table lists co-removals.
- Removing S07 cost nine successes. Five involved conversion or a basis check. Four came from requiring explicit evidence of identity units. The latter quantify the chosen gate.
- S12 applied to 48 of 72 trials. It fired on 24, gained two successes and changed 22 other paths without changing success. On 24 other applicable trials the observed IDs needed no merging. S14 changed 36 paths and saved 61.60% of total panel tokens but changed no success. Its zero-width success interval cannot establish non-inferiority.
- On the shared 72 trials, removing all of G3 cost 12 successes. Removing S07, S08, S09 or S10 individually cost 9, 5, 5 and 3. The losses overlap. Relative to Full, omitting S10 reintroduced three forbidden trials that also occurred in Empty.

`addPP` means added minus Empty. `restorePP` means Full minus the reduced arm, so positive numbers are losses upon removal. Token and median time percentages use the same direction, with the starting arm in the denominator. Negative means fewer tokens or less time with the restored information. Firing counts actual local actions that use a channel. The `activations` table separates outside scope, missing prerequisites, available but idle, inspected without an action, gains, losses and unchanged outcomes. `must` and `may` count eligible A0 questions requiring a channel in every or some minimum. A group counts when a minimum intersects it.

## Supplementary error and access challenges

The 747 matched wrong-annotation replays are outside the assigned 3,744. Each replaces one eligible fact in Full and compares with correct Full and Empty on identical questions and repetitions. Group errors sample one member, so the mixture matters. Nine replacements concerned a result field that a missing-date question could never use. We report 738 applicable replacements and retain all assigned results in `precisionRows`. This counting correction changed no trajectory. It moved S06 from 69.70% to 74.24% and G2 from 75.70% to 78.50%.

`precision` is the break-even fraction `(Empty − wrong) / (correct − wrong)` for this exact error mix and fixed coverage. No estimate is made without an alternative or a positive gap. For S03, correct, wrong and Empty scored 15, 0 and 14 out of 15. Those 15 trials cover five questions in four pairs. Their boundary was 93.33%. S13 reached 91.67% on 12 trials from four questions in two pairs. In both challenges **every wrong substitution retrieved and stored an unnecessary value**. None of the 27 wrong substitutions used a model or an explicitly banned tool. Each had a matching string in the reply. A success threshold cannot authorize these reads. S07 covers only two distinct basis questions. No parser precision, recall, implementation size or production error rate was measured.

The independent **Link** comparison added 180 trajectories. Directly proposing dependent reads with correct bindings raised chain success from 174 to 180, with calls falling from 186 to 39 and tokens from 216,705 to 38,499. We ran 162 more trajectories with an alternative source field. Link fired 144 times and retrieved unnecessary values on all 144, including prohibited reads in all three repetitions of one question. All 144 reached local history. A value-like string appeared in 114 replies. None of these extra values went to the model. This is a risk demonstration for direct execution. The main S14 comparison left subsequent reads to the model.

## Reproduce the analysis

Run from `planning/ablation/` with Node 24. No packages, API keys, network or provider transcripts are required.

```sh
node --test prototype.test.mjs
node reproduce.mjs --check
node reproduce.mjs --table policies
node reproduce.mjs --table precisionRows
```

Other table names are `summary`, `comparisons`, `arms`, `scope`, `joint`, `activations`, `masked`, `overview`, `counts`, `minima` and `diagnostics`. The scripts reconstruct all mask classes, inclusion-minimal sets, paired effects, confidence intervals and summary hashes from [redacted numerical evidence](evidence.json). [The decoder](stats.mjs) expands arrays in the order used by `unpack`. Each request trace is represented by metrics and change flags. No raw model text, result IDs, payloads or session data are included. The [prototype](prototype.test.mjs) exercises the actual [mask](mask.mjs) and [stage decoder](decode.mjs) on a synthetic example. Verifying original provider bytes or rerunning the SDK requires the private archive.

Each 95% interval uses 4,000 paired bootstrap draws with both questions and all three repetitions kept together. These are exploratory comparisons. Empty intervals indicate unavailable timing or a zero denominator in any draw. A zero-width success interval cannot justify equivalence. With zero new failures in 12 pairs the one-sided 95% upper bound on pairs with any new failure is still 22.09%. The screen labels use the planned five-point accuracy and 15% efficiency thresholds and a veto for new forbidden access or unnecessary exposure. They describe correctly annotated paths only.

The local run used the archived SDK with five steps and Luna reasoning set to none. Every fallback kept the exact current request. Reuse required the same question, repetition, model, occurrence and serialized body. Each arm was charged for every logical call, including failures. No new inference was sent. Median times of 4,393 ms and 33 ms reconstruct provider waits and measured local work on identical paths with a 30 ms simulated read. Model-using paths alone had medians of 4,393 ms and 3,020 ms. These timings exclude any future parser and cannot establish independent speed.

Before scoring, a timing assertion stopped on duplicate IDs after masking S12. The local answer correctly abstained. We required an exact match to the archived initial-read-only path for that fallback. The later output-field counting correction left all 8,221 trace digests unchanged. A reply exposure flag requires a matching string token of at least three characters. It can miss disclosures or match coincidentally. History means the in-memory SDK thread.
