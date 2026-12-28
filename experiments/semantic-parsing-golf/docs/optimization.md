# Measured optimization loop

All iteration metrics below come from the **dev-only** run. Experiments never read eval. Iterations are runnable parser configurations measured against the same frozen dev inputs, not an inferred commit history. Reference deltas compare each iteration with the named implementation.

| # | Algorithm | Reference | Source B | Source gzip B | Wasm B | Relation P / R / F1 | Coverage | 256-char P95 µs | HWM KB | gzip B / correct relation | Improvement | Regression |
|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---|---|
| 1 | A: Number and symbol baseline | — | 21,983 | 6,288 | 65,154 | 0.0% / 0.0% / 0.0% | 0.0% | 15.67 | 2,232 | — | — | — |
| 2 | B: Unicode script-transition scan and Han numerals | A | 21,983 | 6,288 | 65,143 | 0.0% / 0.0% / 0.0% | 0.0% | 29.25 | 2,272 | — | — | P95 µs +13.6 |
| 3 | C: Finite-state local classifier and binding cascade | B | 37,786 | 11,288 | 78,637 | 86.7% / 29.5% / 44.1% | 29.5% | 48.36 | 2,352 | 868.3 | P pp +86.7, R pp +29.5 | gzip B +5000.0, P95 µs +19.1 |
| 4 | D: Anchor-first quantity islands and local schemas | C | 37,786 | 11,288 | 86,054 | 89.5% / 38.6% / 54.0% | 38.6% | 58.20 | 2,240 | 664.0 | P pp +2.8, R pp +9.1 | P95 µs +9.8 |
| 5 | E: Multilingual cue tables and ordered slot templates | D | 37,786 | 11,288 | 86,133 | 100.0% / 86.4% / 92.7% | 86.4% | 137.50 | 2,240 | 297.1 | P pp +10.5, R pp +47.7 | P95 µs +79.3 |
| 6 | F: Guarded selective composition; streaming lexing and direct entity fast path | E | 43,095 | 13,594 | 92,145 | 100.0% / 90.9% / 95.2% | 90.9% | 112.76 | 2,276 | 339.9 | R pp +4.5, P95 µs -24.7 | gzip B +2306.0 |
| 7 | NoIdentifiers: Identifier-guard removal (rejected) | F | 32,565 | 9,994 | 83,024 | 93.2% / 93.2% / 93.2% | 93.2% | 99.64 | 2,296 | 243.8 | R pp +2.3, gzip B -3600.0, P95 µs -13.1 | P pp -6.8 |
| 8 | NoStructural: Script-independent scanner ablation (rejected) | F | 32,565 | 9,994 | 86,054 | 100.0% / 86.4% / 92.7% | 86.4% | 96.12 | 2,268 | 263.0 | gzip B -3600.0, P95 µs -16.6 | R pp -4.5 |
| 9 | Proximity: Fallback to closest alphabetic token (rejected) | F | 40,359 | 13,281 | 93,149 | 97.7% / 95.5% / 96.6% | 95.5% | 121.98 | 2,348 | 316.2 | R pp +4.5, gzip B -313.0 | P pp -2.3, P95 µs +9.2 |
| 10 | Golf: Standalone source-minimized quantity matcher | A | 2,239 | 854 | 81,919 | 66.7% / 4.5% / 8.5% | 4.5% | 5.58 | 2,256 | 427.0 | P pp +66.7, R pp +4.5, gzip B -5434.0, P95 µs -10.1 | — |
| 11 | Tiny: Unicode, constraint and schema tier | Golf | 16,762 | 4,994 | 77,138 | 89.5% / 38.6% / 54.0% | 38.6% | 45.26 | 2,344 | 293.8 | P pp +22.8, R pp +34.1 | gzip B +4140.0, P95 µs +39.7 |
| 12 | Micro: Multilingual, condition and range tier | Tiny | 32,565 | 9,994 | 86,054 | 100.0% / 86.4% / 92.7% | 86.4% | 102.78 | 2,300 | 263.0 | P pp +10.5, R pp +47.7 | gzip B +5000.0, P95 µs +57.5 |
| 13 | Small: Full SAIC, including length descriptions | Micro | 37,874 | 12,300 | 92,145 | 100.0% / 90.9% / 95.2% | 90.9% | 116.39 | 2,280 | 307.5 | R pp +4.5 | gzip B +2306.0, P95 µs +13.6 |
| 14 | Maximum: Extended unit and connector lexicons | Small | 38,513 | 12,748 | 92,482 | 100.0% / 90.9% / 95.2% | 90.9% | 127.31 | 2,272 | 318.7 | — | gzip B +448.0, P95 µs +10.9 |

**Dev Pareto frontier (minimize gzip source, maximize relation F1):** Golf, Tiny, NoIdentifiers, Small, Proximity.
**Same frontier with at least 99% relation precision:** NoStructural, Micro, Small.
**Three-axis dev frontier (also minimize 256-character P95):** Golf, Tiny, NoStructural, NoIdentifiers, Small, Proximity, F.
**Three-axis frontier with at least 99% relation precision:** NoStructural, Small, F.
Exact ties remain on the frontier. The unconstrained algorithm with highest F1 is not necessarily the safest.

The proximity and identifier ablations quantify the safety/recall trade-off. The early bound checks, streaming scanner and direct entity path avoid syntax-independent work; the dev benchmark was rerun after those changes.

## UD prose iterations

The [projection diagnostic](ud_evaluation.md#why-the-original-recall-was-zero)
found no projected predictions before exact matching. The frozen UD dev set
has 7,357 gold edges; the synthetic dev set has 44. UD metrics below are
micro averages. Only UD train/dev and synthetic dev were used to select rules.

| Trial | Change | UD train P / R / F1 | UD dev P / R / F1 | Synthetic dev P / R | Synthetic dev P95 @256 |
| --- | --- | --- | --- | --- | ---: |
| Baseline | Original closed patterns; no projected predictions | — | 0.00 / 0.00 / 0.00 | 100.00 / 90.91 | — |
| 1 | Adjacent known count nouns and negated predicates; rejected | — | 88.67 / 2.45 / 4.76 | 100.00 / 90.91 | 119.66 µs |
| 2 | Reject auxiliary candidates, ranges, grouped digits and ambiguous unit compounds | 98.76 / 4.88 / 9.30 | 99.39 / 2.22 / 4.33 | 100.00 / 90.91 | 254.41 µs |
| 3 | Add spelled range endpoints and restrictive/approximate cue guards | 99.20 / 4.76 / 9.09 | 100.00 / 2.16 / 4.23 | 100.00 / 90.91 | 132.04 µs |
| 4 | Expand count nouns, including Cyrillic, Devanagari and Southeast Asian forms | 99.20 / 4.80 / 9.17 | 99.14 / 3.14 / 6.09 | 100.00 / 90.91 | 147.31 µs |
| 5 | Block adjacent month and magnitude cues; freeze | 99.20 / 4.80 / 9.17 | 100.00 / 3.14 / 6.09 | 100.00 / 90.91 | 115.02 µs |

The frozen parser recovered 231 dev edges without false positives. On a
single held-out evaluation, UD test was **96.60% / 2.48% / 4.83%** (227/235
predictions correct), below the 99% precision target. Synthetic eval was
**100.00% / 77.42% / 87.27%**. No test feedback was used to tune rules.
