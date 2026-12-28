# Confidence and abstention under 100,000 bytes

## Protocol frozen before scoring unseen

Use stage **22** as the primary candidate. Score exact directed number → head edges as in [the original benchmark](README.md#scoring-and-findings). Both pooled targets must hold on this same candidate, with precision at least 99% and recall at least 40%. Also report recall averaged equally over languages with at least one eligible edge, the largest language's share of gold edges and results without that language.

- 20 is the prior baseline.
- 21 generates the expanded candidate pool, including technical measurements, amounts, counts and calendar forms.
- 22 removes ambiguous proposals. Look for numeric fragments, range endpoints, competing units and classifiers, unstable date attachment, and compound boundaries.
- 23 keeps only strong proposals such as explicit classifier links, direct counts with familiar heads and some dates with visible particles. All stages keep independent unit and value edges.

The levels are ordered rule decisions. They carry no probability or statistical guarantee. The runtime uses no model, network, allocation or language argument. Measure observed precision by level using the nested differences 21 minus 22, 22 minus 23, and 23. Report costs of abstention including both correct and incorrect proposals dropped.

Earlier calibration, parallel and transfer results and examples informed rule edits. All five earlier splits are historical comparisons. Use the 11 previously unused UD r2.18 development files pinned in [unseen.sha](unseen.sha), the available development counterparts of the 14 transfer sources. Indonesian CSUI, Vietnamese TueCL and Chinese HK had no file at the corresponding URL. Exclude exact reconstructed texts in all earlier splits and deduplicate within unseen before scoring. Same-source style and near duplicates may remain. This checks new sentences from known sources. Future edits require another independent comparison.

## Results

[7339cbd](https://github.com/rdlabo-dev/agent-inside/commit/7339cbd477e333d7883c5d10c0284ce23208730d) froze stages 21–23, the input manifest and the protocol before evaluation. Stage 22 meets both pooled targets on the new sample. Its performance depends heavily on the language mix. Keep it experimental.

### Unseen sentences

There are 4,280 sentences and 3,299 eligible links. Each link must match both directed byte spans. Precision and recall below are percentages. Mean recall weights the eleven languages equally.

| Stage | Correct | False | Precision | Recall | Mean recall |
|---|---:|---:|---:|---:|---:|
| 20 previous | 722 | 49 | 93.645 | 21.885 | 26.324 |
| 21 all proposals | 2,001 | 52 | 97.467 | 60.655 | 34.624 |
| 22 primary | 1,734 | 8 | 99.541 | 52.561 | 32.117 |
| 23 strong only | 1,180 | 0 | 100.000 | 35.768 | 9.735 |

The wider inventory accounts for the recall improvement. Filtering removes 44 of 52 false links and 267 of 2,001 correct links. The rejected band has 85.85% observed precision, the supported-only band 98.58% (554/562) and the strong band 100% (1,180/1,180). Zero errors on this sample cannot guarantee future accuracy.

German HDT contributes 2,340 of 3,299 gold relations (70.93%) and 1,409 of the 1,734 correct predictions, including many explicit technical units. Excluding German, stage 22 recovers 325 of 959 with 8 errors, **97.60% precision and 33.89% recall**. The baseline has 87.11% and 31.70% on that subset. French and German clear both targets individually. The remaining languages fall short on at least one metric. Swedish has only 12 gold edges.

| Language | Correct / emitted | Gold | Precision | Recall |
|---|---:|---:|---:|---:|
| de | 1409 / 1409 | 2340 | 100.0 | 60.214 |
| en | 16 / 17 | 43 | 94.118 | 37.209 |
| es | 100 / 103 | 233 | 97.087 | 42.918 |
| fi | 10 / 10 | 43 | 100.0 | 23.256 |
| fr | 41 / 41 | 71 | 100.0 | 57.746 |
| ko | 28 / 28 | 93 | 100.0 | 30.108 |
| pt | 83 / 84 | 201 | 98.81 | 41.294 |
| ru | 20 / 23 | 92 | 86.957 | 21.739 |
| sv | 1 / 1 | 12 | 100.0 | 8.333 |
| th | 9 / 9 | 86 | 100.0 | 10.465 |
| tr | 17 / 17 | 85 | 100.0 | 20.0 |

The post-run audit verified nested selections on all 4,280 sentences. Five of the eight false links point to scale words (Spanish millones three times and Russian тысяч twice). The remaining heads are US$, anos and метров. No retuning followed. A useful next experiment is to distinguish a scale followed by its own noun from a scale used as a standalone amount, with independent data and an equal-language recall target.

### Historical comparisons

All historical stage 20 rows matched [the prior run](followup.csv). These comparisons reuse data and are not independent evidence of generalization. The filter sacrifices recall on the previous 17-language splits, especially when a numeral can attach to a later part of a compound date.

| Split | Stage 20 precision / recall | Stage 22 precision / recall |
|---|---:|---:|
| Calibration | 99.596 / 45.347 | 99.568 / 40.852 |
| Previous blind | 98.710 / 41.576 | 98.814 / 37.209 |
| Original test | 97.943 / 40.481 | 98.124 / 36.747 |
| Parallel | 92.924 / 36.198 | 99.799 / 40.170 |
| Transfer | 93.588 / 19.802 | 99.907 / 56.248 |

[Full table](confidence.csv) includes per-language counts, exact sentence matches and node diagnostics. In the 25 visible diagnostic examples, stages 20–22 each found 25 of 38 relations without a false link. Stage 23 found 23. No model calls or SDK changes were made. LLM input, output, latency and answer accuracy remain unmeasured.

### Size and speed

The complete uncompressed Wasm with all variants and the measurement ABI is 68,315 bytes (27,526 gzip). The native shared object is 88,352 bytes. The remaining 31,685 Wasm bytes are unused. The [native probe](time22.csv) on the same repeated 256-character input took 105.98 μs median at stage 20 and 130.77 μs at stage 22, about 23% slower. Shared-host tails vary substantially. The parser does an additional pass over adjacent tokens and checks the proposed boundaries.

### Reproduction

Follow [the previous prerequisites](FOLLOWUP.md#cost-and-reproduction), including treebank licensing checks. Run from this directory. Corpora stay under target.

```sh
set -e
bash build.sh
python3 perf.py 20 21 22 23
python3 challenge.py 20 21 22 23
for part in dev test train parallel transfer unseen; do
  python3 fetch.py "$part"
done
for part in calibration blind test parallel transfer unseen; do
  python3 validate.py "$part" --confidence > "target/conf-$part.csv"
done
awk 'NR==1 || !/^split,/' target/conf-{calibration,blind,test,parallel,transfer,unseen}.csv >target/reproduced.csv
diff -u confidence.csv target/reproduced.csv
python3 confidence.py --audit
```
