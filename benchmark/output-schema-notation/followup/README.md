# Should Agent Inside change its lookup hints?

| Same 200 questions, Luna | Success | First required tool | Mean total tokens | Tokens per success | Wasm delta |
|---|---:|---:|---:|---:|---:|
| Current = F, compact schema | **172/200** | **87.5%** | 1,352 | 1,572 | baseline |
| None | 119/200 | 72.5% | **818** | 1,374 | unmeasured |
| Historical compact | 137/200 | 68.0% | 993 | 1,449 | unmeasured |
| D, TypeScript literal | 166/200 | 84.5% | 1,002 | 1,207 | +1,569 B |
| E, typed paths | 168/200 | 84.0% | 980 | **1,167** | +2,845 B |
| G, pretty schema | 169/200 | 85.5% | 1,601 | 1,894 | unmeasured |

**Keep the current default. Test E next in apps with wide catalogs.** E saved 27.5% of total tokens and 25.8% per success. It lost four net successes. The paired E minus Current interval spans −7 to +3 percentage points by question and −6.18 to +1.98 by template. The data cannot rule out a loss exceeding either practical margin. Savings are much clearer at 372 tokens per trial [293, 458]. Full JSON retains constraints and complex branches the path renderer cannot always express.

Current, E and None are the observed success versus mean usage frontier. Including renderer size keeps D in consideration. None fails many handoffs. G cost more than Current and won fewer tasks. A claim about production size would require the ordered schema conversion as well as the measured renderer.

[Design and budgets](protocol.md) · [Measurements](results/summary.csv) · [Contrasts and intervals](results/contrasts.csv) · [Interactions](results/interactions.csv) · [Trial index](results/trials.csv) · [Reproduction](methods.md)

## 0. What happened in the previous 3,400 trials?

We reanalyzed [the original study](../README.md) independently. Its scores and files remain intact. “First” follows its definition, including abstaining on a missing ID. Recovery means eventual success given a wrong first proposal or omission. Reaching all required reads excludes missing-ID tasks in that column.

| Arm | First | Success if first right | Recovery | Reached all reads | Strict success | Auxiliary success |
|---|---:|---:|---:|---:|---:|---:|
| A | 66.6% | 92.3% | 26.9% | 77.9% | 70.4% | 71.6% |
| B | 70.3% | 93.5% | 20.8% | 79.0% | 71.9% | 72.8% |
| C | 70.1% | 92.2% | 23.2% | 79.3% | 71.6% | 72.2% |
| D | 82.1% | 95.0% | 23.0% | 87.3% | 82.1% | 82.2% |
| E | 80.3% | 92.7% | 29.9% | 86.7% | 80.3% | 80.7% |

Of 109 C→E gains, 69 went from a wrong first proposal to a required one. Of 50 losses, 24 went in the opposite direction. Across all flips where first-choice correctness stayed the same, E still gained 15 net successes. The association cannot identify mediation. In the exclusive [classification](results/old-flips.csv) we assign formatting first, then first choice, invalid handoff, other arguments, order, final or interpretation, and unknown. The counts for gains/losses are 0/2, 69/23, 9/2, 2/3, 0/0, 21/5 and 8/15. We cannot distinguish a misread value from an incorrect final answer without further evidence. Requests containing extra successful reads consumed 73,456 tokens for C and 50,164 for E. These are entire request costs, not counterfactual savings.

[Auxiliary scoring](results/old-selection.csv) left the rank unchanged. The CE gain moved from 8.68 to 8.53 points. Question resampling gives [3.94, 13.43] for strict scoring. Grouping by 22 task kinds gives [1.25, 17.34]. [Dropping one template](results/old-templates.csv) left +5.47 to +9.84 points. The wider template interval matters more for new domains.

An [answer-aware oracle](results/old-oracle.csv) reaches 90.44% choosing per underlying question or 90.00% per catalog. The cheapest realized usage per question gives 69.41% at 919 tokens. Pre-call choices based only on hint length give 70.44%. The depth ≥2 and sibling width ≥8 rule always selected E here (80.29%). These catalogs are too narrow to demonstrate adaptive gains.

## 1. Comparing the production path

The table above uses fresh trials only. On the original 60 questions Current and E both passed 55, D passed 57. On the 80 structure tasks Current passed 62 and E passed 60. On the 60 type tasks Current passed 55 and E passed 53. Extra whitespace alone increased G usage by 249 tokens [183, 318] versus Current. The 200 questions were run once per distinct request strategy. Identical conditions share trials. The independent 40-question repetition panel below reports variation.

The provider removes the Zod dialect marker before compact serialization. The original offline full-schema estimates included that marker. Treat those estimates as schema-text measurements only. This follow-up measures the SDK wire form. No correction to prior provider usage or pass counts is needed.

## 2. Factorial comparison

The 180 non-nullable questions have a complete eight-cell design, with D as a reference. Each tuple indicates array, optional and primitive type information.

| Arm | Flags | Passes | First | Mean tokens | Per success |
|---|---|---:|---:|---:|---:|
| A | 000 | 136 | 71.1% | 1,022 | 1,353 |
| B | 100 | 137 | 72.2% | 999 | 1,313 |
| H | 010 | 128 | 70.0% | 1,008 | 1,418 |
| C | 110 | 133 | 73.3% | 997 | 1,349 |
| I | 001 | 145 | 76.7% | 1,038 | 1,289 |
| J | 101 | 148 | **85.0%** | 1,009 | **1,228** |
| K | 011 | 144 | 78.3% | 1,032 | 1,290 |
| E | 111 | **149** | 82.8% | 1,018 | 1,230 |
| D | literal | 146 | 82.8% | 1,041 | 1,283 |

| Effect in points | Estimate | Question 95% | Template 95% |
|---|---:|---:|---:|
| Array | +1.94 | −1.25 to 5.28 | −3.79 to 7.76 |
| Optional | −1.67 | −3.61 to 0.14 | −3.98 to 0.00 |
| Type | +7.22 | 1.39 to 13.06 | 0.00 to 15.09 |
| Array × optional | +1.67 | −0.83 to 4.44 | −0.80 to 5.90 |
| Array × type | +0.56 | −6.11 to 6.94 | −7.98 to 8.52 |
| Optional × type | +3.33 | 0.28 to 6.67 | −0.57 to 8.85 |
| Three-way | −1.11 | −7.22 to 4.44 | −2.75 to 0.00 |

Type increased initial selection by 9.03 points [3.61, 14.58]. Its success interval includes zero after multiplicity adjustment. A→I added 5.00 points, I→J 1.67, I→K −0.56, J→E 0.56, I→E 2.22 and I→D 0.56. No evidence establishes that types alone suffice. On the [30 changed optional pairs](results/changed-only.csv), J→E was +3.33 [−13.33, 20.00]. Identical hints dilute that uncertainty in the 180-task comparison. On 20 separate nullable questions E passed 19 versus 14 without nullability (+25 points [0, 50]). Preserve the distinction, pending broader evidence. The [original versus repeat panel](results/stability.csv) compares matched first repetitions without pooling.

## 3. Do field descriptions replace types?

On 28 questions A and I passed 20/22, 20/22, 19/21 and 21/23 respectively across desc_0 through desc_3. Each observed gap was two tasks. I versus A at desc_3 minus the same contrast at desc_0 was 0 points [−28.57, 28.57]. Explaining types in prose increased A first accuracy from 57.1% to 75.0% and mean usage from 829 to 862. Symbolic I with business descriptions tied prose A with structural descriptions at 21/28. D rose from 21 to 26 successes with business descriptions. There is insufficient evidence that either channel replaces the other. Tool descriptions stayed fixed, including at desc_0, so this measures field wording only.

## 4. How similar were the alternatives?

Each level uses eight questions with two naming schemes. L0–L2 had 16/16 final successes for every arm. At L3, A passed 12, I passed 14 and None passed 8. At L4, A passed 9 and I passed 13. The AI gain relative to L0 was +25 points [0, 62.5]. The [summary](results/summary.csv) separates explicit type instructions from ordinary business wording and neutral names from business aliases. At L5 either source delivered an equivalent answer. All arms passed 16/16, and first choice has no unique ground truth. The catalogs have only two tools. L3 also differs in type, and I and E produce identical hints in this panel. No general similarity threshold follows.

## 5. When did hints matter?

| Exposure | Success / 63 | First required | First usable in order | Tokens | Per success |
|---|---:|---:|---:|---:|---:|
| Never | 21 | 71.4% | 27.0% | 649 | 1,948 |
| First request only | 48 | 81.0% | 74.6% | 927 | 1,217 |
| After execution | 30 | 74.6% | 33.3% | 743 | 1,560 |
| Always | 50 | 76.2% | 71.4% | 993 | 1,251 |

The first-only condition captured 27 of the 29 net gains over no hint. Removing later hints saved 66 tokens but changed success by −3.17 points [−15.87, 9.52]. No timing arm reported cached tokens. On 30 handoffs, 28 no-hint attempts started with the downstream tool before its input was available. It counted as a required tool in the original metric. The supplementary order check exposes this failure. First-only and always both passed 21/30. After injecting the same correct source read, None passed 30, Current 28 and I and E 26 each. This control changes the starting state and consumes one scripted SDK step. It supports testing early selection separately. It cannot show that later hints are generally harmful.

## 6. Union coverage and the English tau pilot

All 258 localized tools have a string success or error object. Across the tree there are another 480 nullable unions, 18 object unions discriminated by required constants and six other object unions. No other non-null primitive or unclassified unions surfaced. Of the success branches, 186 contain JSON encoded as text. The renderer preserves this boundary. It introduces no synthetic success flag.

| Projection | Rendered | o200k tokens | Limit |
|---|---:|---:|---|
| U1 full | 258 | 111,645 | Reference |
| U2 annotated TypeScript union | 258 | 74,277 | Descriptive syntax, constraints are annotations |
| U3 paths with branch headings | 258 | 74,961 | Uses local literals when flattening would be ambiguous |
| U4 common lines plus branches | 258 | 75,477 | No common top-level paths to factor |
| U5 success only | 258 | 71,955 | Loses every error branch |

[Inventory](results/unions.csv) counts renderability on these fixtures only. U2 saved 33.5% of schema text. A disposable Wasm build matched all 258 projections and added 5,031 bytes (1,886 gzip). The SDK comparison found 36 byte-level differences from numeric default serialization (0.0 versus 0) before canonicalization and no semantic differences. The pinned catalog cannot establish general union support.

| Custom agent on text-v1 | Airline | Retail | Telecom | Agent tokens |
|---|---:|---:|---:|---:|
| None | 1 | 1 | 1 | 196,426 |
| Current = U1 | 1 | 1 | 1 | 341,166 |
| U2 | 1 | 0 | 1 | 317,383 |

We used the first released English task in each domain at tau2 9daa383b5fe51615248e320759c86a9e100ba5fa. Development Luna for agent, simulator and judges, reasoning none, one trial, 200 official steps and ten errors, five SDK steps per message. The official runner owns tasks, simulator and reward. Only the custom Agent Inside bridge adds specification-derived metadata and transforms model hints. Existing size omissions still apply. Identical conditions were combined. The arms ran sequentially in table order, up to three tasks at once. Costs exclude simulator and judge usage. The retail miss passed the language assertion but failed the database check. Trial count and different conversations prevent attributing that outcome to the renderer. This is a custom pilot with no leaderboard claim. [Trial rows](results/tau-trials.csv) and [provider usage](results/tau-usage.csv) omit private simulator contents. available_hints is before arm substitution.

## 7. Replication

| Model, 40 matched questions | Current | None | A | I | D | E |
|---|---:|---:|---:|---:|---:|---:|
| Luna | 33 | 23 | 25 | 30 | 33 | 32 |
| Terra | 39 | 29 | 35 | 37 | 39 | 40 |

Terra gained 5 points from AI versus 12.5 for Luna. The between-model contrast was −7.5 [−22.5, 5]. Luna with I passed five fewer than Terra with A. Terra with E hit the ceiling. A single win over Current cannot establish equivalence or a new default. Luna disagreement across three repetitions ranged from 5.0% (I) to 18.3% (A). Model IDs are aliases. No other provider credentials were available in this environment.

## Decision and remaining risk

- **Retain** Current for general use. Reject replacing it with G, None or Historical on this evidence. Keep E as the first replication candidate. The compact and pretty comparison measures formatting alone.
- **Retest** primitive types, arrays and nullable hints where the schema can change a call. At L4 the AI gain came mainly from explicit type requests. Before treating this as a broad gain, repeat with unfamiliar business names, independently authored tasks and more than two competitors.
- **Unresolved** whether optional markers, detailed descriptions, first-only exposure, union projection or a model-specific default can protect accuracy. The empirical noninferiority screen on 40 Terra questions is especially fragile with no E failures.
- For Current versus E the observed discordance suggests about 4,089 independent pairs at a 2-point margin or 655 at 5 points, roughly 3,889 or 455 more than the initial 200. First-only versus always needs about 7,967 or 1,275 pairs under the same planning assumptions. Expand templates before adding repetitions. These are precision planning estimates, with no guarantee of adequate power under clustering or a true negative gap.
