# Universal Dependencies evaluation

**No parser variant emitted a scorable quantity or negation relation on the
29,046 public UD test sentences.** All 11 candidates therefore had zero recall
on this projection. The 100% relation precision reported for Variant F on the
synthetic fixtures does not establish precision on arbitrary natural language.

## Reproduce

Run these from the crate directory:

```sh
python3 scripts/fetch_ud.py
cargo run --release --bin ud_eval
```

The downloader obtains the official [UD v2.16](https://universaldependencies.org/)
test splits from the repositories and tag in
[the checksum manifest](../benchmarks/ud_treebanks.txt). It verifies downloaded
and cached bytes. The treebanks stay in a gitignored cache and retain their
upstream terms; they are neither shipped nor used by the parser. The Rust
evaluator reads that cache offline, without any training or tuning. It writes
[ud_results.json](../benchmarks/ud_results.json), including per-candidate,
per-language rates, prediction counts and equal-weight language macros.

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

## Results

All sentences aligned. The 15 initial languages account for 24,009 sentences,
5,568 scorable numeric modifiers and 2,145 scorable negation edges. The six
additional UD languages (Italian, Dutch, Polish, Indonesian, Greek and Swedish)
account for 5,037 sentences, 972 numeric modifiers and 481 negation edges.
Swedish replaces Swahili in this public-data comparison; the synthetic split
is unchanged. A further 78 numeric modifiers and 142 negation edges could not
be scored because an endpoint was part of a multiword token.

| Language | Sentences | Scorable nummod | Scorable negation |
| --- | ---: | ---: | ---: |
| ar | 680 | 318 | 0 |
| de | 977 | 147 | 127 |
| el | 456 | 90 | 0 |
| en | 2,077 | 174 | 92 |
| es | 1,721 | 596 | 322 |
| fi | 1,555 | 306 | 211 |
| fr | 416 | 110 | 140 |
| hi | 1,684 | 544 | 184 |
| id | 557 | 331 | 43 |
| it | 482 | 112 | 0 |
| ja | 543 | 144 | 87 |
| ko | 989 | 83 | 0 |
| nl | 596 | 80 | 0 |
| pl | 1,727 | 78 | 250 |
| pt | 1,167 | 282 | 178 |
| ru | 8,800 | 1,550 | 561 |
| sv | 1,219 | 281 | 188 |
| th | 1,000 | 372 | 205 |
| tr | 1,100 | 81 | 0 |
| vi | 800 | 238 | 0 |
| zh | 500 | 623 | 38 |

For each of A–F, Golf, Tiny, Micro, Small and Maximum, both language groups
had 0/0/0 precision/recall/F1 and a 100% empty-projection rate. False binding
rate is reported as zero because there were no projected predictions to
assess. The JSON also reports full-graph abstention, which can differ when a
parser emits an out-of-scope edge such as `Unit`.

| Candidate | Initial macro full-graph abstention | Unseen macro full-graph abstention |
| --- | ---: | ---: |
| A | 100.0000% | 100.0000% |
| B | 100.0000% | 100.0000% |
| C | 100.0000% | 100.0000% |
| D | 99.9751% | 100.0000% |
| E | 99.9329% | 100.0000% |
| F | 99.9329% | 100.0000% |
| Golf | 100.0000% | 100.0000% |
| Tiny | 99.9751% | 100.0000% |
| Micro | 99.9329% | 100.0000% |
| Small | 99.9329% | 100.0000% |
| Maximum | 99.9329% | 100.0000% |

## Why the synthetic and public results differ

The synthetic benchmark deliberately covers the parser's target constructions.
The public treebanks include much broader vocabulary and syntactic uses of
numbers. For example, English EWT annotates `185 pages` and `48 hours` as
`nummod`; the parser has no general noun-attachment rule for those heads. It
also attaches the year `1993` to the non-adjacent head `bombing` in
“1993 World Trade Towers bombing.” That is not a local entity count. A semantic
head can span more than one word, while the basic UD head is a single syntactic
word. Exact span scoring also distinguishes a parser cue such as `Do not` from
a UD dependent of just `not` (covered by the evaluator's unit test).
Contractions, morphological negation, and different treebank choices about
`Polarity=Neg` limit what this narrow projection can measure.

The outcome is evidence of low public-data coverage for the current rules,
not an estimate of public semantic precision or proof that out-of-scope
relations are correct. UD does not label this parser's range, unit, schema or
argument-verification semantics. A richer evaluation needs independently
annotated semantic spans and development data separate from these UD tests.
