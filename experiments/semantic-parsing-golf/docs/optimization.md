# Measured optimization loop

All iteration metrics below come from the **dev-only** run. Experiments never read eval. Iterations are runnable parser configurations measured against the same frozen dev inputs, not an inferred commit history. Reference deltas compare each iteration with the named implementation.

| # | Algorithm | Reference | Source B | Source gzip B | Wasm B | Relation P / R / F1 | Coverage | 256-char P95 µs | HWM KB | gzip B / correct relation | Improvement | Regression |
|---:|---|---|---:|---:|---:|---|---:|---:|---:|---:|---|---|
| 1 | A: Number and symbol baseline | — | 21,983 | 6,288 | 65,154 | 0.0% / 0.0% / 0.0% | 0.0% | 84.28 | 2,280 | — | — | — |
| 2 | B: Unicode script-transition scan and Han numerals | A | 21,983 | 6,288 | 65,143 | 0.0% / 0.0% / 0.0% | 0.0% | 43.74 | 2,224 | — | P95 µs -40.5 | — |
| 3 | C: Finite-state local classifier and binding cascade | B | 37,764 | 11,273 | 78,637 | 86.7% / 29.5% / 44.1% | 29.5% | 219.00 | 2,332 | 867.2 | P pp +86.7, R pp +29.5 | gzip B +4985.0, P95 µs +175.3 |
| 4 | D: Anchor-first quantity islands and local schemas | C | 37,764 | 11,273 | 86,054 | 89.5% / 38.6% / 54.0% | 38.6% | 101.05 | 2,328 | 663.1 | P pp +2.8, R pp +9.1, P95 µs -117.9 | — |
| 5 | E: Multilingual cue tables and ordered slot templates | D | 37,764 | 11,273 | 86,133 | 100.0% / 86.4% / 92.7% | 86.4% | 421.07 | 2,256 | 296.7 | P pp +10.5, R pp +47.7 | P95 µs +320.0 |
| 6 | F: Guarded selective composition; streaming lexing and direct entity fast path | E | 37,764 | 11,273 | 86,054 | 100.0% / 90.9% / 95.2% | 90.9% | 1047.05 | 2,256 | 281.8 | R pp +4.5 | P95 µs +626.0 |
| 7 | NoIdentifiers: Identifier-guard removal (rejected) | F | 32,543 | 9,979 | 83,024 | 93.2% / 93.2% / 93.2% | 93.2% | 127.04 | 2,340 | 243.4 | R pp +2.3, gzip B -1294.0, P95 µs -920.0 | P pp -6.8 |
| 8 | NoStructural: Script-independent scanner ablation (rejected) | F | 32,543 | 9,979 | 86,054 | 100.0% / 86.4% / 92.7% | 86.4% | 124.75 | 2,348 | 262.6 | gzip B -1294.0, P95 µs -922.3 | R pp -4.5 |
| 9 | Proximity: Fallback to closest alphabetic token (rejected) | F | 35,028 | 10,960 | 87,159 | 97.7% / 95.5% / 96.6% | 95.5% | 176.01 | 2,344 | 261.0 | R pp +4.5, gzip B -313.0, P95 µs -871.0 | P pp -2.3 |
| 10 | Golf: Standalone source-minimized quantity matcher | A | 2,239 | 854 | 81,919 | 66.7% / 4.5% / 8.5% | 4.5% | 5.86 | 2,248 | 427.0 | P pp +66.7, R pp +4.5, gzip B -5434.0, P95 µs -78.4 | — |
| 11 | Tiny: Unicode, constraint and schema tier | Golf | 16,762 | 4,994 | 77,138 | 89.5% / 38.6% / 54.0% | 38.6% | 59.28 | 2,256 | 293.8 | P pp +22.8, R pp +34.1 | gzip B +4140.0, P95 µs +53.4 |
| 12 | Micro: Multilingual, condition and range tier | Tiny | 32,543 | 9,979 | 86,054 | 100.0% / 86.4% / 92.7% | 86.4% | 173.72 | 2,280 | 262.6 | P pp +10.5, R pp +47.7 | gzip B +4985.0, P95 µs +114.4 |
| 13 | Small: Full SAIC, including length descriptions | Micro | 32,543 | 9,979 | 86,054 | 100.0% / 90.9% / 95.2% | 90.9% | 175.78 | 2,248 | 249.5 | R pp +4.5 | P95 µs +2.1 |
| 14 | Maximum: Extended unit and connector lexicons | Small | 33,160 | 10,414 | 86,391 | 100.0% / 90.9% / 95.2% | 90.9% | 150.06 | 2,348 | 260.4 | P95 µs -25.7 | gzip B +435.0 |

**Dev Pareto frontier (minimize gzip source, maximize relation F1):** Golf, Tiny, Small, Proximity.
**Same frontier with at least 99% relation precision:** Small.
**Three-axis dev frontier (also minimize 256-character P95):** Golf, Tiny, NoStructural, NoIdentifiers, Small, Maximum, Proximity.
**Three-axis frontier with at least 99% relation precision:** NoStructural, Small, Maximum.
Exact ties remain on the frontier. The unconstrained algorithm with highest F1 is not necessarily the safest.

The proximity and identifier ablations quantify the safety/recall trade-off. The early bound checks, streaming scanner and direct entity path avoid syntax-independent work; the dev benchmark was rerun after those changes.
