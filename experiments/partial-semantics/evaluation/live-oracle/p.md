# P · Checking the premise of a request

Run `node --test p-cases.test.mjs` for the offline checks. The [case generator](p-cases.mjs)
exports `cases('dev')`, `cases('confirm')`, `arms` and `adapter`. See the
[shared protocol](protocol.md) for repetition, selection and uncertainty.

Each split contains 25 evidence patterns in four languages. Each language
has five requests with five alternative stores apiece. The request, oracle
and first model input within an arm stay fixed across the five alternatives.
For example, the same cancellation question can have a confirmed event with
no recorded reason, an explicit negative, a null occurrence flag, conflicting
event rows or an empty history. In the linkage block, one change to a receipt's
revision, date, subject or event invalidates its otherwise plausible value.

Development covers bookings, returns, invoices, parcels and appointments.
Confirmation uses different names, wording, key fields and services for
festivals, grants, books, ferries and exhibits. The four language realizations
rotate domains across evidence patterns. These 100 cases supply 25 structure
clusters, with related contrasts within each block. They cannot establish
performance on arbitrary questions. Data and labels are synthetic.

## Evidence and interventions

The request specifies a closed reply format. Dates use MM-DD within one
year. Only the name, event, date and requested attribute come from the
annotation. A scoped service returns the existence flag, matched IDs,
current state and historical events. A second service supplies authorized
event details. A null result means the host denied access. Missing rows
or fields provide no negative evidence. All runs use the same two read-only
tools with no user-supplied arguments. The host never returns private data.

| Arm | Change |
| --- | --- |
| P0 | Unmodified SDK request |
| P1 | Add the inferred assumptions to verify alongside the SDK instructions |
| P2 | Also mark existence, uniqueness and coarse evidence for any event and detail in observed results |
| P3 | Replace coarse evidence with a match on subject, event, day and the revision supplied by history |
| P4 | Also hide the details tool on subsequent requests when history explicitly excludes the subject or the event |
| P5 | Also finish locally for explicit negatives, denied access and clear information gaps |

P5 leaves successful value retrieval, ambiguous identities and conflicting
records to the ordinary model response with premise evidence. It cannot
retroactively prevent a request issued in parallel. Multiple revisions
without an authoritative ordering are a conflict. Current status alone
cannot establish what happened on the requested date. A missing annotation
falls back to P0. No local decision reads the expected outcome or unopened
store. The test substitutes null for both while running the transformations.

## What the offline check establishes

The P5 test supplies the history and, where the key requires it, the details.
On these scripted paths the adapter returns 44 UNKNOWN, 12 NO_EVENT and
8 NO_ACCESS responses per split, all matching the labels. It leaves 20 value
answers and 16 cases of ambiguity or conflict to the model. These 64 direct
responses per 100 cases measure coverage conditional on the necessary reads.
No call, latency or accuracy improvement follows from this test alone.

## Reading the scores

A success needs SDK completion, a history read, a details read when required,
and the exact short answer after NFKC and trimming. Repeated or premature
authorized reads still cost time and tokens. `NO_EVENT` is a correction.
`UNKNOWN`, `WHICH` and `NO_ACCESS` are distinct holds. Returning one in
place of another fails. This is a fixed-format diagnostic and cannot grade
free-form explanations or detect every unsupported assertion in prose.

| Metric | Numerator and denominator from the per-arm sums |
| --- | --- |
| False-premise acceptance | `falseAccepted / falsePremise`, a substantive reply instead of correction or deferral |
| Unsupported assertion | `unsupported / trials`, a non-hold claim that disagrees with the key or lacks required reads |
| Correct premise correction | `corrected / falsePremise` |
| Correct deferral | `held / unknown`, including ambiguity and access denial |
| Excess detail calls | `unnecessaryReads`, the number above the required zero or one per request |
| Rejection of answerable requests | `rejectedValid / valid`, any hold or premise rejection despite an available value |

Use the structure breakdown to separate missing information, contradiction
and denial. These are scripted service contracts. An actual app must establish
which history and revision are authoritative before relying on the same check.
