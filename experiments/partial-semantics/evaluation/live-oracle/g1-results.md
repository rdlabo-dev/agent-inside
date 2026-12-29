# Does a graph make a three-room question harder?

**No general disadvantage appears here.** Luna did better on triples in
aggregate and worse in English. Following aliases and interpreting the
answer symbols both mattered. Even identical inputs often received
different answers. All figures below include correct U replies.

## Original inputs

Exactly one measured answer per [export](../scope/probe.mjs) ID. Correct
2,950/4,320. Original prompts used 475,956 input and 22,698 output tokens.
Each row below holds the other two axes fixed across 2,160 pairs. A drop
means a success became a failure. Intervals resample five operators, not
4,320 independent tasks. See [paired counts](results/paired.csv),
[groups](results/breakdown.csv) and [the probe scores](results/original-score.json).

| Change | Success | Gain / drop | Δ pp [95%] | New overclaims | Δ input | Δ output | Δ total | Δ p50 / p95 ms |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Text to triples | 1,381 → 1,569 | 440 / 252 | +8.70 [6.16, 11.11] | 54 | −13,500 | −968 | −14,468 | −2 / −84 |
| Name to alias | 1,516 → 1,434 | 262 / 344 | −3.80 [−6.11, −1.57] | 70 | +6,480 | +404 | +6,884 | +15.5 / +78 |
| Reverse facts | 1,474 → 1,476 | 352 / 350 | +0.09 [−3.24, 3.38] | 100 | 0 | +90 | +90 | +2.5 / −146 |

At similar input length (within 5%), triples gained 6.76 points on
1,080 pairs. In English they lost 11 successes out of 540. The other
languages gained 44 (Japanese), 71 (Spanish) and 84 (Chinese). Dropping
English gives +12.28 points, an overstatement of the full result.
[All exclusions and individual strata](results/subsets.csv) are retained.
Binding lost 35 successes with aliases. Exactly-one lost none on net.
Both original conditions include alias definitions. Only their use in
facts changes. This isolates a lookup cost even at similar input length.

## Separate language and response controls

The [localized run](results/localized-score.json) scored 2,613/4,320.
Triples gained 5.60 points [1.94, 10.42] overall and lost 4.63 in
English. Alias use lost 3.84 points. Across 864 negative inputs the
original scored 575, changing only instructions scored 422, changing
only the proposition to a positive statement that every room was booked
scored 609, and changing both scored 528. One operator cannot establish
a general localization effect. These panels ran at different times.

The [challenge](challenges.md) used 4,968 additional calls. For the same
540 questions, a fresh text/triples comparison gained 5.00 points
[−1.67, 13.33]. Its interval includes a loss. Repeating identical prompts
changed 144 and 138 answers versus the first draw (26.7% and 25.6%).
Reversing facts changed 198 (36.7%). Counting every flip as an order
effect would overstate sensitivity. Exchanging the required T and F
symbols, then decoding them, dropped success from 383 to 304 (−14.63
points). The score also measures instruction following. A malformed
reply remains a failure.

## Would a partial interpretation help?

Under the [specific simulated error law](noise.md), clean local answers
plus the observed original fallback improve mean accuracy by 12.53 points
at 99% precision and 40% recall, and 6.27 at 20% recall. The same mixtures
add an expected 2.47 and 1.23 unsupported assertions. The mean-only
break-even precision of 53.965% is unsafe as a deployment criterion.
See [all rates](noise-g1.csv). No actual parser supplied these labels.

**CONDITIONAL** for using short triples and resolving aliases on this
closed task. **INCONCLUSIVE** for a general graph advantage or a latency
benefit. The earlier limit-dependent full graph changed how much evidence
was present. Neither those panels nor this three-room panel answer how
well these formats work throughout a full agent run.

### Could a format penalty explain the result?

A post hoc [audit](format-audit.mjs) accepts a leading uppercase letter
followed by whitespace or punctuation. Run `node format-audit.mjs results`.
It does not check a later explanation for contradictions. Keep the strict
scores primary. On the original, invalid replies numbered 32 for prose
and three for triples. The relaxed scores were 1,393 and 1,572 out of
2,160. In the localized panel 320 prose and 311 triple replies were
invalid, with relaxed scores of 1,353 and 1,606. Across formats the
localized advantage relative to original changes from −337 strict
successes to −6 leading-letter successes. Avoid interpreting that large
strict decline as a loss of reasoning ability alone.
