# Can we improve numeric attachment across languages within 100,000 bytes?

**Stage 18** more than doubles recall on fresh text. Its 98.77% precision misses the 99% point target. Use it for further research only. The original 17-treebank test now clears 99%, but it was seen during the previous study. These are scores for decimal numeral → syntactic head links, not model answers, description compression or all semantic relations.

|Evaluation|Stage|Correct / emitted|Precision|Recall|Macro F1|
|---|---|---:|---:|---:|---:|
|[Calibration](calibration.csv)|15 baseline|1526 / 1666|91.60%|10.03%|12.88%|
|Calibration|17 broad|5241 / 5398|97.09%|34.44%|47.71%|
|Calibration|18 primary|3809 / 3828|99.50%|25.03%|38.89%|
|[Fresh holdout](blind.csv)|15|555 / 600|92.50%|10.77%|13.36%|
|Fresh holdout|17|1702 / 1763|96.54%|33.04%|45.14%|
|Fresh holdout|18|1200 / 1215|98.77%|23.29%|35.28%|
|[Original test](comparison.csv)|15|219 / 238|92.02%|8.10%|11.59%|
|Original test|17|882 / 913|96.60%|32.61%|45.34%|
|Original test|18|609 / 613|99.35%|22.51%|36.89%|

## Language balance

The fresh split has 6,726 sentences and 5,152 gold relations. Correct links span 17 languages, up from seven. Equal-language mean recall improved from 9.65% to 22.00%. The population standard deviation across language recalls fell from 18.13 to 7.64 percentage points. Eight languages had no false positives, sometimes on just five predictions. The approximate pooled Wilson 95% interval is 97.97–99.25%, ignoring clustering by sentence and treebank. A stable 99% precision claim would be premature.

|Language|Baseline recall|Primary recall|Primary correct / emitted|Primary precision|
|---|---:|---:|---:|---:|
|ar|0.0%|20.596%|83 / 84|98.81%|
|de|0.0%|15.655%|49 / 51|96.078%|
|en|32.418%|29.121%|53 / 54|98.148%|
|es|61.678%|29.252%|129 / 131|98.473%|
|fi|0.0%|29.897%|87 / 87|100.0%|
|fr|39.788%|23.607%|89 / 90|98.889%|
|hi|0.0%|32.374%|90 / 90|100.0%|
|id|0.753%|19.962%|106 / 106|100.0%|
|ja|0.0%|34.756%|171 / 172|99.419%|
|ko|0.0%|29.412%|5 / 5|100.0%|
|pt|26.939%|17.143%|42 / 43|97.674%|
|ru|0.0%|19.57%|82 / 82|100.0%|
|sv|1.852%|16.049%|26 / 26|100.0%|
|th|0.0%|7.865%|14 / 14|100.0%|
|tr|0.565%|16.384%|29 / 29|100.0%|
|vi|0.0%|9.524%|2 / 4|50.0%|
|zh|0.0%|22.88%|143 / 147|97.279%|

The baseline still recovers more links in Spanish, Portuguese, English and French. The tighter rules give up general plural guesses to reduce false positives. Vietnamese has only four predictions and Thai recall remains under 8%. Thai has no correct links on the original PUD test. Turkish IMST has zero eligible gold links there. Japanese went from zero to 38/121 gold links on the same test. Many new hits are calendar expressions. Recovering those does not imply the ability to handle arbitrary nouns or negation.

## Design and protocol

A manual list of surface forms and local grammar supplement the common scanner. Markers may precede the number (Arabic, Finnish, Thai and Indonesian date expressions) or follow it (e.g. time, people and counts). Check adjacent CJK date boundaries, reject ranges, and retain classifier → number and number → entity for explicit animal classifiers. The numeric head can itself be a unit under UD. The unit relation remains separate. Stage 17 accepts more symbols, productive suffixes and ambiguous forms. Stage 18 restricts these, including withholding a redundant reverse link for kg. On 25 visible diagnostics stage 18 and 15 both recovered 25/38 with no false links. Stage 17 had four false links. These examples are development checks.

We inspected development and calibration frequencies and errors to write the rules. There are no learned weights or runtime dictionaries outside the binary. We first tried suffixes and dates, then rejected range endpoints and ambiguous scale words. Accepting more CJK compound time expressions reduced calibration precision. The final rules restrict that expansion. No model or hidden language setting is used.

Commit d5511c0 froze candidates, scorer and split before evaluating the new holdout. The previous test remains a comparison only. Keep the original [scoring protocol](README.md#scoring-and-findings). For fresh data take the UD r2.18 training files in [train.sha](train.sha), including Thai TUD, Turkish BOUN alongside IMST for additional support, and Russian SynTagRus shard A. Drop exact reconstructed texts from both prior splits, then deduplicate across files. Reserve texts with first SHA-256 byte divisible by four before analysis. Use the remaining 19,937 sentences for development. Same-source near duplicates can remain. This is a custom holdout, not an official UD leaderboard. Use new data for subsequent tuning.

## Reproduce

From this directory with the [original prerequisites](README.md#reproduce), run the following. Verify upstream licenses before fetching. The scorer checks all input hashes. To compare a separate implementation, append its local adapter command to the validate.py invocation using the [same line format](README.md#try-it-offline).

```sh
bash build.sh
python3 fetch.py dev
python3 fetch.py test
python3 fetch.py train
for split in calibration blind test; do
  python3 validate.py "$split" > "target/$split.csv"
done
diff calibration.csv target/calibration.csv
diff blind.csv target/blind.csv
diff comparison.csv target/test.csv
python3 challenge.py 15 17 18
python3 perf.py 15 17 18
```

The full Wasm, including earlier ablations, measures **31,368 bytes** (13,853 gzip). Native shared object 40,176 bytes. Parser source 20,633 bytes (5,237 gzip). The build fails above 100,000 raw Wasm bytes. After freezing, replacing two whitespace-split word lists with compiled matches and delaying substring scans increased Wasm by 2,336 bytes. Comparing the old and new CLI outputs on all 33,499 eligible input rows before deduplication gave byte-identical results for each of stages 15, 17 and 18.

[Before](timing-before.csv) and [after](timing.csv) native timings use the same repeated 256-character input. Stage 18 median fell from 81.09 to 56.98 µs. Stage 15 in the latter run took 38.67 µs. Stage 18 p95 was 83.23 µs in that run, but the shared-host tail varied widely even for the unchanged baseline. Timings include a count-only callback. No paid model trial or SDK change.
