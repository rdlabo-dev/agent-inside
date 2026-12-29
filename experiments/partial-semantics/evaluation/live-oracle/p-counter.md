# When does correcting the premise go too far?

**Reject unconditional stopping on the first negative record.** The
[original P5 check](p.md) saw one stable snapshot from each service.
Across 50 complete evidence bundles that challenge this assumption,
six of its 44 local replies were wrong. P4 would hide the details tool
in three cases without sufficient grounds. A separate four-case test
changes the service contract to allow partial pages.

## Replay

Run `node --test p-counter.test.mjs`, `node p-counter.mjs` and
`node p-counter.mjs audit`. The last command emits every observation,
expectation, reply and suppression decision. The [generator](p-counter.mjs)
uses the original P4 and P5 transforms unchanged, with neither store nor
answer key available to them. Each result value passes its service schema.
The same contrasts run against the English development and confirmation
schemas. Counts below apply to **each** schema. The second run checks field
mapping and adds no independent evidence about reasoning.

The unit is one decision after all listed observations are available.
Several bundles represent calls that completed together before generation.
The stress test does not show that the SDK would schedule those calls, that
a model would choose them, or that hiding a tool prevents an earlier call.
An ordinary handoff counts as neither a successful answer nor an error.
No model, latency or cost result is inferred.

## Complete observations

A non-null receipt supports only its own subject, event, day and revision.
Here an exact receipt and explicit denial have equal authority. Contradictions
require withholding a definite answer. Missing entries prove nothing.
No snapshot or conflicting revision has automatic priority.

| Contrast | Bundles | P5 replies | Wrong | P4 suppressions | Unjustified |
| --- | ---: | ---: | ---: | ---: | ---: |
| Every subset of four receipt keys changed, event true or false | 32 | 31 | 1 | 16 | 1 |
| Repeat the same read, reversing distinct observations | 10 | 7 | 4 | 3 | 1 |
| A second event with its own matching receipt | 4 | 3 | 0 | 3 | 0 |
| Conflicting index, explicit absence, unlisted or conflicting event | 4 | 3 | 1 | 2 | 1 |
| Total | 50 | 44 | 6 | 24 | 3 |

- In `excluded-0`, history denies an event but an exact receipt supports it.
  P5 reports NO_EVENT and P4 suppresses further detail reads. Changing only
  the receipt day, revision, event or subject makes that correction appropriate.
- In `blankDetails-ab`, an empty response precedes a matching receipt.
  P5 reports UNKNOWN. Reversing the two responses leaves the answer to the
  model. All four distinct repeated-read pairs change decisions with order.
- In `absenceWithMatch`, the index says the subject does not exist and
  simultaneously lists it with a positive event. P5 asserts absence.

## Costs of two exploratory vetoes

Both controls delegate when repeated snapshots disagree or an explicit
absence conflicts with a matched subject. Before an event correction, the
broad control delegates on any receipt. The linked control delegates only
when a receipt matches a historical row on all four keys. The latter check
can still match an unrelated event in a mixed batch.

| Control on 50 complete bundles | Local replies | Wrong | Suppressions | Unjustified |
| --- | ---: | ---: | ---: | ---: |
| Frozen | 44 | 6 | 24 | 3 |
| Broad veto | 19 | 0 | 2 | 0 |
| Linked veto | 34 | 0 | 17 | 0 |

Both vetoes give up valid local corrections. The linked veto loses three
in the mixed batch alone. These controls were developed on these probes.
Their zero observed errors cannot justify adoption.

## Partial service pages

A separate host flag marks an observation as incomplete. Under this changed
contract even an apparent exclusion applies only to one page. The required
action is to continue or hand off. The original transforms never used this
flag. P5 stopped on all four pages, twice with NO_EVENT and twice with
UNKNOWN. P4 suppressed follow-ups on both apparent negatives. Both vetoes
defer on all four. A service with provisional flags needs a way to distinguish
them from authoritative findings before a client can safely stop.
