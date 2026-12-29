# Separate check on the other six oracle tasks

The live run tests only V3/V4. Check whether apparent advantages on the
other 54 cases depend on perfectly complete annotations. This offline
extension is separate from the [frozen V3/V4 protocol](protocol.md).
No additional live calls or regrading of the pilot.

- Keep every base and stress judgment, including abstentions. Treat the
  original semantic input as the real facts. Delete one atom from a
  *copy* used for the decision. Keep the truth fixed, even when it
  becomes impossible to recover. Include every deletion independently.
- For V1/V2/V8, delete each query feature, then each candidate feature
  separately. Report all five original methods and distinguish failing
  to choose, choosing the wrong candidate and choosing when the answer
  should be a handoff. Show both wins and losses against direct checks.
- For V5/V6, hide each left or right feature separately. For V7, hide
  each observation or answer feature separately. Keep requested field
  names unchanged. Report true/false positives and negatives for all
  four original methods. A false positive for V6 would discard a distinct
  record. A false positive for V7 would accept insufficient evidence.
- Separately test a possible use for vectors without pruning on all
  V1/V2/V8 catalogs. Once two compatible candidates have been found,
  ambiguity is certain. Until then, continue to the end. Count candidates
  checked in source, reversed, typed cosine and reverse-tie cosine order.
  Verify that every final decision equals the exhaustive structural
  control. Count all candidates scored to produce either cosine order.
  This is a count of checks, not time saved.
- Keep per-task, per-side counts, plus a full audit. Do not pool with the
  live run, interpret correlated variants as independent observations,
  search for a threshold or change the SDK.

This tests dependence on complete features. An error on missing
information does not contradict a result conditional on its presence.
