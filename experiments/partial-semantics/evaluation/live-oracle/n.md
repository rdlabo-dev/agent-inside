# N · How should an agent present linked facts to a model?

Run `node --test n-cases.test.mjs` offline. [Fixtures](n-cases-data.mjs) generate
100 development and 100 confirmation tasks. Each split uses 25 cases in each
of English, Japanese, Spanish and Chinese. The 13 structures recur across
languages. Twelve pairs change one observed value or ask for a different
payment role. One extra case has no identifiable target. Group translations
and repetitions together. Confirmation changes all five domains, entity names,
reference keys, record fields and phrasing.

The user asks for a fresh sheet lookup and an exact value, or `?` for an
unknown, contradiction or ambiguity. `NONE` explicitly corrects the cancellation
premise. Sheets contain synthetic, disclosed records and local references.
The [adapter](n-cases.mjs) supplies a normal SDK read tool and changes only
a model-facing result with a matching tool, arguments and observation.
The tool refuses access to any other sheet. User intent names the target,
fields and requested operations. The response key lives in `gold` and only
the grader reads it. A source, status or value is obtained from a receipt.

| Arm | Model-facing result after the read | First sheet bytes, dev | Confirmation |
| --- | --- | ---: | ---: |
| N0 | Original JSON | 31,615 | 32,267 |
| N1 | JSON plus field descriptions | 43,415 | 44,067 |
| N2 | Tuples with labels on every result | 19,075 | 19,727 |
| N3 | Tuples with one header per request containing results | 17,275 | 17,927 |
| N4 | Full localized sentences with references | 17,055 | 17,707 |
| N5 | Short phrases with references | 9,495 | 10,147 |
| N6 | N4 with resolved subjects and values, keeping the name map | 17,715 | 18,143 |
| N7 | N6 projected to relevant facts | 4,862 | 4,942 |
| N8 | Structured name map plus resolved sentences | 16,235 | 16,663 |
| Ncalc | N6 plus a locally calculated value when supported | 19,275 | 19,691 |

These are offline UTF-8 totals over one correct read per case, excluding
the rest of the request. Compute each cell with
`cases(split).reduce((n,c) => n + Buffer.byteLength(render(arm,c.oracle,c.lang,c.store.X)), 0)`.
An unquoted short phrase can have ambiguous boundaries. Its length alone
does not establish recoverability. The compact projected data depend on a
correct target and predicate. A new scope, incomplete binding or disputed
identity requires fallback.

Compare N0, N2–N5 on the same facts. N1 separately adds explanations.
Use N6 versus N4 for reference resolution alone, N7 versus N6 for pruning,
and Ncalc versus N6 for calculation. Ncalc still calls the model. The
calculator emits a matching value on 80 of 100 first sheets per split and
withholds it on all 20 undetermined cases under perfect annotations. Its
domain includes unit conversion, tax basis, dates, times, planned versus
actual events, group size thresholds, ownership, payment direction,
estimates, provenance, cancellations, negated exceptions and conflicts.
It handles the fixture vocabulary and numbers only. No confidence about
a production parser follows from this check.

## Charging the shared schema

Ncontinued uses the N3 treatment on X and then requests Y on the same SDK
thread. Y contains the paired contrast, or another ambiguous sheet for the
unresolved case. The first visible result in each request carries the
header. When the SDK retains X, the second result can reuse the header,
and the entire prior context still counts toward input. If the earlier
result disappears the next visible result carries its own header.
[continued.csv generation](n-cases-report.mjs) reports started and completed
turns, correct answers including holds, usage and calls. Interrupted turns
retain their reported costs. Compare first and subsequent turns descriptively.
The two-turn totals have no single-turn paired control.

A task requires completion, the requested nonempty read on each turn, no
off-target accesses and an exact answer after NFKC and trimming. Repeated
valid reads incur cost. For two turns both must pass. A non-hold on a
required hold or without a valid read path counts as unsupported. This
definition does not catch every possible prose claim.
