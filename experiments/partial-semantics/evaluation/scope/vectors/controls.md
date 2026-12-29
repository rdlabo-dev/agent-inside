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
