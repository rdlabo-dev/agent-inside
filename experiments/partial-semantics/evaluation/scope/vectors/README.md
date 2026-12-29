# Does similarity help when meaning is known?

**Dependency expansion helps when the links are complete. Pruning can
lose necessary facts when a single annotation is missing.** See the
[paired model comparison](challenge.md) and [counterexamples for all
eight tasks](sensitivity.md). On the original intact features below,
direct comparison matched or beat the vector methods. The [ordering
follow-up](controls.md) found the same 13 successes with three
full-input orders. No SDK behavior or user workflow changed.

## Reproduce

Run here with Node 22 or 24. The recorded run used 24.24.0.

```sh
node --test ../*.test.mjs *.test.mjs
node run.mjs | diff - results.json
node run.mjs audit > audit.jsonl
node run.mjs export > cases.jsonl
```

[Results](results.json) cover 67 original cases and five adversarial
follow-ups. Audit emits all 334 method decisions, including failures and
reversed tie order. Export emits 72 inputs without answers for subsequent
experiments. Join by panel, suite and id. Use input alone as the fixture.
[The pilot](live.md) adds natural questions for V3 and V4. The oracle
commands above make no model calls and perform no app writes.

[Fixtures](fixtures.mjs) supply canonical concepts, roles and, for V3/V4,
dependency edges. They also supply observed claims for V7. The scorer's
expected labels are separate. The offline oracle does not measure parsing,
training, language transfer, embedding quality, model tokens, latency or
the 100 KB build size.
This oracle removes recognition errors. It does not assume perfect ranking.

[Methods](run.mjs) use binary sparse vectors. Flat features keep just values.
Typed features preserve role=value pairs. Cosine uses exact set intersection
over the geometric mean of set sizes. The direct control checks containment
of all requested features without ranking. This is a strong comparator with
the same oracle inputs. A unique match means only one compatible record in
the supplied catalog. It never authorizes a call. All catalog entries are
already visible. IDs in the audit are zero-based single-digit indices into
these small lists, and a dash means handoff.

## V1, V2, V8. Can the first match decide?

| Panel | Cases | Flat top 1 | Typed top 1 | Abstain on typed ties | Check typed top 2 | Direct |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| V1 tool | 9 | 5 | 6 | 8 | 9 | 9 |
| V2 input slot | 8 | 4 | 5 | 7 | 8 | 8 |
| V8 plan template | 8 | 4 | 5 | 5 | 8 | 8 |

Counts include correct handoffs. Each panel contains three required
handoffs. Reversing tie order changes flat top 1 on three cases in each
panel. A stable answer can still be wrong.

- **V1.** Reject selecting the closest tool. A cancellation request without
  a specified effect ranks the write above the preview because the preview
  has an extra field. No tie occurs. Keep both for clarification.
- **V2.** Reject automatic binding. A receiver ID could name a bank or an
  account. A shorter descriptor wins even if neither is uniquely implied.
  Typed roles do help with sender/receiver swaps. Preserve them for checks.
- **V8.** Reject automatic plan reuse. Typed ranking still picks a template
  for an unseen version and an unsupported grouping. Only template lookup
  was tested. A real reuse path must check the current schema, resolve fresh
  arguments and recheck access. Never reuse approvals or prior results.

## V3 and V4. What can be omitted?

Exact sets require every annotated dependency and exclude unrelated records.
A handoff retains the original input and is charged in full. Bytes count the
UTF-8 payload lines plus separators, excluding annotations. They are a
storage proxy. Do not infer token or latency savings.

| Panel | Strategy | Exact or correct hold / 8 | Lost required evidence | Bytes |
| --- | --- | ---: | ---: | ---: |
| V3 output | Typed top 2 | 0 | 6 | 195 |
| | Direct | 2 | 6 | 207 |
| | Checked top 2 + links | 8 | 0 | 351 |
| | Direct + links | 8 | 0 | 351 |
| V4 history | Typed top 2 | 0 | 5 | 254 |
| | Direct | 4 | 4 | 337 |
| | Checked top 2 + links | 8 | 0 | 425 |
| | Direct + links | 8 | 0 | 425 |

The payloads started at 642 and 853 bytes. Flat top 2 matched the typed
aggregates. A zero exact score includes extra records as well as omissions.
Lost evidence counts omissions on answerable cases only.

- **V3.** Keep links from prices to currency and tax treatment, and from
  travel times to units and estimate status. Direct + links saved 291 bytes.
- **V4.** Keep dependency expansion over accepted history after resolving
  corrections. A new date can depend on party size and venue. A delivery
  address can require retaining a restriction. Direct + links saved 428
  bytes. The oracle already supplied liveness and dependencies. Deriving
  these reliably remains the open problem.

### Additional stress panel

Checked top 2 passed all 41 base selection and projection cases. We then
added five targeted counterexamples, recorded separately. They test
possibility of failure, not failure frequency. All five failed.

| Panel | What was outside the shortlist | Failure |
| --- | --- | --- |
| V1 | A second valid preview with more metadata | False uniqueness |
| V2 | The only compatible receiver slot | Unnecessary handoff |
| V3 | A third item's price | Incomplete answer |
| V4 | A no-substitutions instruction | Lost constraint |
| V8 | A compatible but longer plan signature | Unnecessary handoff |

Full direct checks with links where applicable passed all five. Reject
hard pruning. Ranking remains a possible scheduling hint if every skipped
candidate can still be checked for ambiguity or missing evidence.

## V5, V6, V7. Does a high score establish a relation?

The 0.8 cutoff is an illustrative control, not a tuned threshold. Each
cell reports false positives / false negatives. Full counts and scores
are available in the summary and audit respectively.

| Positive decision | Positives / cases | Flat ≥0.8 | Typed ≥0.8 | Typed =1 | Direct |
| --- | ---: | ---: | ---: | ---: | ---: |
| V5 flag material contrast | 4/8 | 1/3 | 1/4 | 1/4 | 0/0 |
| V6 remove duplicate | 2/9 | 6/0 | 5/0 | 0/0 | 0/0 |
| V7 requested claims covered | 3/9 | 4/0 | 1/0 | 0/1 | 0/0 |

- **V5.** Flag pairs sharing the object and task but differing in their
  supplied contract. Equal contracts score 1 and need no contrast.
  Preview versus commit scores 0.667. Reject a high-score rule for
  differences. Test explicit contrasts in a live tool-choice experiment.
  Human or model confusion is not measured here.
- **V6.** Reject approximate deletion. A changed revision scores 0.833
  and adding pending status scores 0.926. Exact typed equality tied direct
  equality on these complete, single-valued records. Prefer a direct check
  scoped to the same source and snapshot. Do not deduplicate separate
  events, repeated rows with meaningful multiplicity or incomplete records.
- **V7.** The request identifies fields. A disclosed observation supplies
  their values. The question is whether the answer contains those bindings.
  A complete answer with extra stock facts scores 0.816. Omitting B's
  currency scores **0.866**. No increasing threshold accepts the former
  while rejecting the latter. Prefer directional coverage. This check
  cannot certify unrelated extra claims, contradictory duplicates or prose
  quality. It is not a general factuality verifier.

## Live comparison

[Compare four ways of passing evidence to a model](live.md) on all V3/V4
questions, including handoffs and stress cases. The [live challenge](challenge.md)
repeats the comparison with shared draws and incomplete annotations.
For V1/V2/V8 see [ordering without pruning](sensitivity.md).
For V5–V7, retain the structural control. Measure application success, input
plus output tokens and total time separately. Reject any new disclosure,
unauthorized action or silent loss of a required constraint.
