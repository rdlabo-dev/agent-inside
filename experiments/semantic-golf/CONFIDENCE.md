# Confidence and abstention under 100,000 bytes

## Protocol frozen before scoring unseen

Use stage **22** as the primary candidate. Score exact directed number → head edges as in [the original benchmark](README.md#scoring-and-findings). Both pooled targets must hold on this same candidate, with precision at least 99% and recall at least 40%. Also report recall averaged equally over languages with at least one eligible edge, the largest language's share of gold edges and results without that language.

- 20 is the prior baseline.
- 21 generates the expanded candidate pool, including technical measurements, amounts, counts and calendar forms.
- 22 removes ambiguous proposals. Look for numeric fragments, range endpoints, competing units and classifiers, unstable date attachment, and compound boundaries.
- 23 keeps only strong proposals such as explicit classifier links, direct counts with familiar heads and some dates with visible particles. All stages keep independent unit and value edges.

The levels are ordered rule decisions. They carry no probability or statistical guarantee. The runtime uses no model, network, allocation or language argument. Measure observed precision by level using the nested differences 21 minus 22, 22 minus 23, and 23. Report costs of abstention including both correct and incorrect proposals dropped.

Earlier calibration, parallel and transfer results and examples informed rule edits. All five earlier splits are historical comparisons. Use the 11 previously unused UD r2.18 development files pinned in [unseen.sha](unseen.sha), the available development counterparts of the 14 transfer sources. Indonesian CSUI, Vietnamese TueCL and Chinese HK had no file at the corresponding URL. Exclude exact reconstructed texts in all earlier splits and deduplicate within unseen before scoring. Same-source style and near duplicates may remain. This checks new sentences from known sources. Future edits require another independent comparison.
