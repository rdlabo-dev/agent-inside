# Follow-up design frozen before main

Use the unchanged 200 primary questions, one new repetition each. Hold tool validation, user, task, arguments, results, system text except read hints, relay and low effort fixed. Four workers maximum, 800 ms dispatch spacing, five SDK steps. Rotate by seeded hash order within each question. Stop on allowance exhaustion. Save all completed failures and infra events separately. Matching question, model, repetition, history, timing and byte-identical catalog hints share a physical trial. No original observation enters new scores. No outcome-based exclusions or candidate selection. No snapshot or seed available.

| Phase | Questions or settings | Separate physical calls to agent before cross-phase reuse | Planning tokens | Minutes |
|---|---:|---:|---:|---:|
| 0 offline | 200 | 0 | 0 | 0 |
| Pilot | 3 | 28 | 42k | 1 |
| 1 | 200 | 1200 | 1.80M | 40 |
| 2 plus nullable | 180 + 20 | 832 | 1.25M | 28 |
| 3 | 28 | 330 | 495k | 11 |
| 4 | 96 | 480 | 720k | 16 |
| 5 plus fixed | 63 + 30 | 352 | 528k | 12 |
| 6 tau pilot | 3 | 9 | 450k | 15 |
| 7 including repeat | 40 | 880 | 1.32M | 30 |

Budget proxy 1,500 tokens per custom trial, two seconds wall at four workers. Allow 50k per tau trial including simulator and judges. No USD meter or paid fallback. Main 2,530 unique jobs. Repeat 660. Pilot is for plumbing only. Measure Terra and repeat Luna twice on index mod 5 equal to 3. Reserve these data for replication. No other authenticated model provider in the experiment environment.

Primary success contrasts by phase, first to second. Adjust within phase by Bonferroni, two-sided 95% family intervals, 10,000 paired draws seed 42. Report both question and template resampling. Preserve clusters across variants. Allow 2 pp and 5 pp margins only if both adjusted lower bounds exceed the negative margin, ignoring degenerate samples. Other metrics and subgroups exploratory. Use discordance under zero net effect for indicative independent paired sample needs at 80% power, not a forecast of independent variants per template.

1. Current to D, E, None, Historical and G. F aliases Current. Same historical paths as #632, extended to primitive arrays without appending types.
2. Main effects as matched high minus low averages, interactions as differences of differences. Seven factorial contrasts plus AI, IJ, IK, JE, IE, ID. Exclude groups 7 and 12. Separately compare typed paths without and with nullability in those groups.
3. AI within each description stratum. Only output docs vary. Tool descriptions stay intact. Business text is a fixed field dictionary, independent of question and answers.
4. AI within each level. Use balanced neutral names and business aliases. L5 is unidentifiable. Accept safe clarification without a call or exact evidence from either interchangeable source. Exclude L5 from normative choice accuracy. Analyze engineered and business wording separately.
5. P0 to P1, P2 and P3, P3 to P1. P1 first request only. P2 begins after the first execution. A batch shares one exposure. Zero-call answers never enter P2. Include tool-free read schema suffixes. Separate fixed-source replay injects an unbilled correct lookup before live generation and consumes one SDK step.
6. Use the released English pilot on three domains, development Luna profile, official scoring. Compare no hint, unchanged full and the shortest branch-preserving candidate with explicit alternatives. No custom score pooling.
7. AI, Current to E, Current to I within each model. Compare repetition one between models. Use all three Luna repetitions for stability.

Exact trimmed answer, all required successful calls and no invalid execution. Preserve the original first-choice convention for missing IDs. Secondary sensitivity only for comma spacing in ordered group 4 and exact integer-valued numeric equivalents where requested. No unordered-set tasks. No normalization of IDs. Measure observable state substitutions, nested or array ID arguments, invalid numeric IDs and input-type mismatches separately. Never infer a structural error from the wrong lookup. Repeated tool proposals proxy retries. Count extra valid reads separately.
