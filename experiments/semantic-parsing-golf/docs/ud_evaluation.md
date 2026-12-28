# Universal Dependencies evaluation

Variant F moved from zero projected predictions to **227 correct edges out
of 235 predictions** on 29,046 official UD test sentences. It reached
**96.60% precision, 2.48% recall, and 4.83% F1**. It did not meet the 99%
precision target on held-out public text.

## Reproduce

From the crate directory:

```sh
for split in train dev; do
  python3 scripts/fetch_ud.py --split "$split"
  cargo run --release --bin ud_eval -- --split "$split"
done
# Evaluate only after freezing the rules:
python3 scripts/fetch_ud.py --split test
cargo run --release --bin ud_eval -- --split test
```

The downloader verifies cached and downloaded files against checksums for
[UD v2.16](https://universaldependencies.org/). The
[development manifest](../benchmarks/ud_development.txt) pins seven train and
fourteen dev files; Thai PUD is test-only. The
[test manifest](../benchmarks/ud_treebanks.txt) is separate. The external
corpora stay in a gitignored cache and retain their upstream terms. The
offline evaluator writes [train](../benchmarks/ud_train_results.json),
[dev](../benchmarks/ud_dev_results.json) and
[test](../benchmarks/ud_results.json) JSON reports.

## What is scored

- Align surface word forms left to right against the original `# text =` using
  exact UTF-8 byte spans. Allow whitespace between forms, but no character
  normalization or searching forward past a mismatch. Ignore empty nodes.
  Match a multiword token's surface form but do not assign byte offsets to its
  component syntactic words. Exclude mapped edges involving those components
  and count them separately; sentences without text or with alignment failures
  are excluded and counted separately.
- Project basic `nummod` (including subtypes) to `Quantity`. Project
  `advmod` or `aux` (including subtypes) with `Polarity=Neg` to `Negation`.
  Both require the same head span, dependent span, direction and label.
  Other parser relation labels and unrelated UD annotations are out of scope.
- Report precision, recall, F1 and false binding rate on the projected edges,
  along with full-graph abstention and empty-projection rates. A zero denominator
  yields zero, not perfect precision. Macros give each language equal weight,
  including languages whose treebank supplies no mapped negation.

## Why the original recall was zero

The original test report counted predictions before matching them with gold.
It recorded zero projected predictions, even though all 29,046 sentences
aligned. A separate probe inspected the parser graph directly on 12 dev
sentences (one numeric modifier and one negation example each from English,
German, French, Spanish, Japanese and Chinese). None contained a projected
edge before scoring. Gold heads such as German `Tage`, Spanish `meses`
and Japanese `秒間` were outside the original entity lists; quantity
composition needed a recognized entity or a compatible unit at a boundary.
The negation matcher required a known action/target construction, not a
general prose predicate.

To check that direction and byte alignment were not at fault, the evaluator
test aligns unspaced Japanese `17匹のカエル` and scores the parser's
`カエル → 17` edge as correct. Another test matches the new parser's exact
head and dependent spans in Cyrillic quantity and English negation examples.
There is a real granularity mismatch for directives such as `Do not cancel
the reservation.`: the parser emits `cancel → Do not`, whereas UD chooses
`cancel → not`. Multiword semantic heads face the same exact-match
constraint. Such mismatches can lose individual matches, but cannot make
a pre-match prediction count zero. No matching criterion was relaxed.

## Results

| Variant F split | Languages | Scored sentences | Gold | Correct / predicted | Micro P / R / F1 |
| --- | ---: | ---: | ---: | ---: | --- |
| Train | 7 | 73,159 | 31,137 | 1,496 / 1,508 | 99.20% / 4.80% / 9.17% |
| Dev | 14 | 24,120 | 7,357 | 231 / 231 | 100.00% / 3.14% / 6.09% |
| Test | 21 | 29,046 | 9,166 | 227 / 235 | 96.60% / 2.48% / 4.83% |

On test, F scored **178/181** predicted numeric modifiers (98.34% precision,
2.72% recall) and **49/54** negations (90.74% precision, 1.87% recall).
Across the 15 initial languages, the equal-weight P/R/F1 macro was
57.57% / 2.44% / 4.55%; the six unseen languages had no predictions.
Swedish replaces Swahili in the public comparison only. Small and Maximum
matched F on test; A–E, Golf, Tiny and Micro emitted no projected edges.
The other candidates' abstention rates and all counts are in the JSON.
All test sentences aligned; 78 numeric modifiers and 142 negation edges
had a fused-word endpoint and could not be scored.

| Language | Sentences | Gold nummod | Gold negation | F micro P / R / F1 | F false bindings | F full-graph abstention |
| --- | ---: | ---: | ---: | --- | ---: | ---: |
| ar | 680 | 318 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| de | 977 | 147 | 127 | 80.00% / 1.46% / 2.87% | 20.00% | 99.49% |
| el | 456 | 90 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| en | 2,077 | 174 | 92 | 96.15% / 9.40% / 17.12% | 3.85% | 98.75% |
| es | 1,721 | 596 | 322 | 97.65% / 9.04% / 16.55% | 2.35% | 95.29% |
| fi | 1,555 | 306 | 211 | 0.00% / 0.00% / 0.00% | 0.00% | 99.94% |
| fr | 416 | 110 | 140 | 100.00% / 2.40% / 4.69% | 0.00% | 98.56% |
| hi | 1,684 | 544 | 184 | 100.00% / 1.37% / 2.71% | 0.00% | 99.41% |
| id | 557 | 331 | 43 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| it | 482 | 112 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| ja | 543 | 144 | 87 | 0.00% / 0.00% / 0.00% | 0.00% | 99.82% |
| ko | 989 | 83 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| nl | 596 | 80 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| pl | 1,727 | 78 | 250 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| pt | 1,167 | 282 | 178 | 89.74% / 7.61% / 14.03% | 10.26% | 96.66% |
| ru | 8,800 | 1550 | 561 | 100.00% / 2.56% / 4.99% | 0.00% | 99.44% |
| sv | 1,219 | 281 | 188 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| th | 1,000 | 372 | 205 | 100.00% / 1.04% / 2.06% | 0.00% | 99.50% |
| tr | 1,100 | 81 | 0 | 0.00% / 0.00% / 0.00% | 0.00% | 100.00% |
| vi | 800 | 238 | 0 | 100.00% / 1.68% / 3.31% | 0.00% | 99.38% |
| zh | 500 | 623 | 38 | 0.00% / 0.00% / 0.00% | 0.00% | 99.60% |

## Limits

The added prose pass binds adjacent known count nouns and local negation
predicates with explicit ambiguity guards. It does not attempt open-vocabulary
noun attachment, non-adjacent or year/date attachment, or general
morphological negation. UD's gold heads are syntactic words, not necessarily
the spans a semantic application wants. Tokenization, attachment and negation
annotation also vary by treebank. On test, F's empty-projection rate was
99.23%, versus 99.21% full-graph abstention.

The [iteration log](optimization.md#ud-prose-iterations) records selection on
UD train/dev and synthetic dev. Test errors were not used to change rules.
The result does not establish 99% test precision, useful recall across all
languages, or accuracy for unscored semantic relations.
