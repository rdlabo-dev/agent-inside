# Can one parser reach 99% precision and 40% recall under 100 KB?

**Keep this experimental.** Both candidates clear both thresholds on calibration only. On the previously evaluated 17-language split, stage 20 adds 942 correct links and 13 false links over stage 18. At 2,142 correct it can afford 21 errors to meet 99% precision. It makes 28. The new corpora expose larger differences.

Each prediction must recover the directed decimal number → head relation, including both exact UTF-8 spans. See the [original projection](README.md#scoring-and-findings). The input is reconstructed UD text. All stages use the same scorer, including examples with no matching relation. This measures neither arbitrary meaning extraction nor LLM answer quality.

## Results

Precision and recall pool edges. Mean and population SD give equal weight to languages with at least one gold edge. All four columns are percentages or percentage points. [Per-language counts and node metrics](followup.csv) include languages with no predictions. Missing precision is undefined.

| Split | Stage | Correct / emitted | Gold | Precision | Recall | Mean recall | Recall SD |
|---|---:|---:|---:|---:|---:|---:|---:|
| calibration | 18 | 3809 / 3828 | 15216 | 99.504 | 25.033 | 24.43 | 5.81 |
| calibration | 19 | 7119 / 7159 | 15216 | 99.441 | 46.786 | 42.67 | 13.28 |
| calibration | 20 | 6900 / 6928 | 15216 | 99.596 | 45.347 | 40.64 | 16.46 |
| blind | 18 | 1200 / 1215 | 5152 | 98.765 | 23.292 | 22.0 | 7.64 |
| blind | 19 | 2264 / 2296 | 5152 | 98.606 | 43.944 | 39.4 | 13.25 |
| blind | 20 | 2142 / 2170 | 5152 | 98.71 | 41.576 | 36.74 | 16.21 |
| test | 18 | 609 / 613 | 2705 | 99.347 | 22.514 | 25.83 | 13.99 |
| test | 19 | 1130 / 1250 | 2705 | 90.4 | 41.774 | 41.14 | 15.17 |
| test | 20 | 1095 / 1118 | 2705 | 97.943 | 40.481 | 40.09 | 17.25 |
| parallel | 18 | 510 / 622 | 2467 | 81.994 | 20.673 | 19.06 | 14.43 |
| parallel | 19 | 889 / 1064 | 2467 | 83.553 | 36.036 | 37.97 | 22.67 |
| parallel | 20 | 893 / 961 | 2467 | 92.924 | 36.198 | 37.53 | 22.12 |
| transfer | 18 | 569 / 579 | 3833 | 98.273 | 14.845 | 18.35 | 16.31 |
| transfer | 19 | 770 / 822 | 3833 | 93.674 | 20.089 | 30.97 | 22.14 |
| transfer | 20 | 759 / 811 | 3833 | 93.588 | 19.802 | 25.9 | 19.31 |

## What changed

- [18](MULTILINGUAL.md) is the previous conservative baseline.
- [19](https://github.com/rdlabo-dev/agent-inside/commit/6445cbcc8f059304577de5551270605757e81fbb) adds surface forms, monetary prefixes, percentages and a bounded scan along joined dates. For example, in 他在2023年12月31日出發 the three numbers point to 日. With nearby kana in 2023年12月31日に出発 only 31 points to 日. A local writing-system cue can be wrong, especially for titles and mixed text.
- [20](https://github.com/rdlabo-dev/agent-inside/commit/940b5ec4db4f05fddb683b8abbf2ac67b9d4587a) adds abstention for uncertain word boundaries, approximate quantities, ambiguous year labels and redundant unit links. It adds selected counters, measurements and month forms. A bare 3 kg keeps the unit edge. This trades recall for fewer speculative heads. On the 25 visible multi-relation checks, 18 and 20 each recover 25 of 38 with no false links. Stage 19 adds three false links.

The rules use literal strings and local context, without model weights, a language flag or parser dependencies. The vocabulary is manually curated and limited. The runtime still uses no heap allocation. These changes are confined to the experiment.

## Independence and failure modes

UD r2.18 files are pinned by SHA-256. [Earlier splits](MULTILINGUAL.md) retain their original definitions. We used calibration and development examples for rule design. The split named blind and the original test had already been evaluated in the prior round. Treat them as comparisons. We verified that rerunning the frozen stages reproduced the earlier rows.

Stage 19 was frozen before evaluation on [parallel](parallel.sha), 15 PUD test sets. We saw aggregate scores by language before designing stage 20. Stage 20 was frozen before [transfer](transfer.sha), 14 more test sets. For each addition exclude exact reconstructed texts in all older splits, then deduplicate within the addition. Translations, near duplicates and related treebank conventions can remain. Transfer includes Thai TUD and Turkish BOUN with earlier training data from those sources. It is a new set of sentences with a different language mix. German HDT accounts for 2,752 of 3,833 gold edges. Chinese HK has zero eligible gold edges. Comparisons across splits therefore need care.

Language balance worsens. On the previous blind split, stage 20 reaches 60.96% recall for Chinese, 6.18% for Thai and 9.52% for Vietnamese. Arabic falls from 20.60% to 13.40%. The original Thai test has zero correct links at stage 20. On parallel, 46 of 68 errors are Chinese and 10 are Hindi. On transfer, Portuguese contributes 25 of 52 errors and Turkish contributes 10. Korean has zero predictions for 213 gold edges. A post-run inspection of the source files flagged date heads such as 日 and dia. No rules were changed after the transfer evaluation.

For a next trial, label the same surface constructions across independent sources before adding more vocabulary. Separate a unit that is visibly present from a syntactic head that depends on annotation conventions. Report both with the current exact-edge score unchanged. Reserve new unseen material for judging any further edits.

## Cost and reproduction

The full Wasm with all variants and measurement ABI is 51,526 bytes raw and 21,394 gzip. The native shared object is 66,448 bytes. [Same-build timings](time20.csv) for the repeated 256-character native probe give medians of 62.33, 82.88 and 102.20 microseconds for 18, 19 and 20. Stage 20 is about 64% slower than 18 at the median. Tail timings vary on this shared host. [Earlier run](time19.csv) is separate. There was no SDK change, live model call, token saving measurement or end-to-end latency trial.

Use the [original prerequisites](README.md#reproduce) and check each treebank's license before downloading. Raw corpora remain local. Commands run from this directory.

```sh
bash build.sh
python3 perf.py 18 19 20
python3 challenge.py 18 19 20
for part in dev test train parallel transfer; do python3 fetch.py "$part"; done
for part in calibration blind test parallel transfer; do
  python3 validate.py "$part" --followup
done | awk 'NR == 1 || !/^split,/' > target/reproduced.csv
diff -u followup.csv target/reproduced.csv
```
