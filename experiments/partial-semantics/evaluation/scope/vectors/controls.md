# Ordering on the original ID questions

This is an exploratory follow-up, planned after seeing the [primary
results](challenge.md) at `483dbb5f`. Full input got all 16 new variants
right. To give ordering a chance to improve on full, run the three
additional controls on **all** original ID questions, including handoffs
and the two stress cases. Keep the exact same prompts, scoring rules,
model, effort, scheduling and one draw per distinct input. Preserve all
previous answers, wins and losses. No selective repeats or tuning.

Compare cosine order and direct-first order against full and each other.
Compare nearest two with links against checked Top 2 and direct + links.
Count both directions of disagreement, ties, lost evidence, unexpected
answers to unknown questions, tokens and elapsed time. The original and
supplemental draws occur at different times. Do not claim a causal
ordering effect from this small single-draw comparison.

Seven methods on 18 questions give 126 cells. The plan contains 78
distinct prompts. Reuse all 44 previous ID draws. Only 34 new prompts
need a call, accounting for 37 cells. The plan hash is
`f5b9069f6d3878f514474497511f2adac0bbbc83dafbc28dbe8cdd22571a7e9e`.

```sh
node challenge.mjs control-plan | shasum -a 256
```

This separate opt-in command sends only the new synthetic prompts
through the existing ChatGPT login. Use a fresh filename.

```sh
node challenge.mjs controls controls.jsonl
```

## Results

The plan was frozen at `2af252a2`. [All 34 new calls](controls.jsonl)
completed. Total usage was 472,416 input tokens including 397,184
cached, 371 output tokens and 201.704 summed seconds. The first four
rows below reuse the original ID measurements.

| Method | V3 /9 | V4 /9 | Exact /18 | Lost evidence /18 | Unknowns right /3 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full | 5 | 8 | 13 | 0 | 2 |
| Direct | 1 | 5 | 6 | 11 | 2 |
| Direct + links | 4 | 9 | 13 | 0 | 2 |
| Checked Top 2 + links | 4 | 8 | 12 | 2 | 2 |
| Nearest 2 + links | 4 | 7 | 11 | 2 | 3 |
| Direct first, keep all | 5 | 8 | 13 | 0 | 2 |
| Cosine order, keep all | 5 | 8 | 13 | 0 | 2 |

| First method vs second | First only | Second only | Both right | Both wrong | Same prompt |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full vs direct first | 0 | 0 | 13 | 5 | 7 |
| Full vs cosine order | 0 | 0 | 13 | 5 | 4 |
| Direct first vs cosine order | 0 | 0 | 13 | 5 | 7 |
| Nearest vs checked Top 2 | 1 | 2 | 10 | 5 | 6 |
| Nearest vs direct + links | 1 | 3 | 10 | 4 | 4 |

All full-input orders passed the same 13 questions. They could still
give different wrong answers. For the all-prices question, the original
order returned all records including stock, while both reordered versions
returned no records. The nearest method alone among these seven got the
unknown weight right. It failed the tax-only question despite retaining
the answer. These results provide no accuracy reason to add sorting here.

Recompute the comparison and inspect every method cell offline.

```sh
node review.mjs controls
node review.mjs control-audit > controlled-ids.jsonl
```

The all-method audit contains the original ID cells. Never append it to
the primary audit as new observations. For an independent replay, pass
the new primary and supplemental filenames after `controls` or
`control-audit`.
