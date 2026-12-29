# Graph fixtures and end-to-end controls

[Generate](graph-data.mjs) 100 development and 100 confirmation questions.
Each split has 25 questions in each of English, Japanese, Spanish and Chinese.
Development uses studio bookings and fee payments. Confirmation uses ferry
operations and refunds, with different parties, field names, values and wording.
The four language versions, the paired variations, and repeated calls all
share the same 15 structures. They provide 15 clusters per split. Only two
questions per language concern payments or refunds. Treat those domains as
descriptive strata.

| Structure | What changes or has to be checked |
| --- | --- |
| lookup | One status |
| binding | Status and a numeric property of the same entity |
| identification | Two entities with different required statuses |
| multihop | Follow the owner or operator to a named person |
| comparison | Strict ordering versus a tie |
| ownership | A different entity belongs to the named party |
| roles | Both endpoints of a payment or refund |
| negation | Negate the requested status only |
| exception | Ignore one named entity |
| condition | A user-defined numeric threshold |
| timeline | Yesterday versus today or planned versus actual |
| set | An exact count |
| causality | An explicit denial of the event, with a reason on another entity |
| missing | The requested ownership field is absent |
| contradiction | Opposite status entries for one target with no way to resolve them |

Ten structures per language change one observed value while holding the
question and interpretation fixed. The labels are specified separately from
the calculator. The test checks both sides and requires the same outcome on
a projection to relevant observations. The contradiction case has no
unambiguous value. Neither it nor missing data permits a definite assertion.
The causal case tests a false premise only. This panel cannot establish
general causal reasoning or open-ended reference resolution.

The interpretation contains the relation, values in the question, focal
entities and the public entity vocabulary. Predicate names and status
literals use the application's vocabulary. The renderer only introduces
aliases for entities found in observed records. Only after a lookup can
the second edge in a two-step relationship be selected. No calculation
consumes the expected answer. The strict score accepts only a single
uppercase T, F or U after trimming. A T or F on a U target counts as an
unsupported assertion. Other malformed answers fail, with no attempt to
judge their meaning.

[G2 through G6](graph-forms.md) use standalone prompts. [G7](graph-data-sdk.mjs)
holds the read-only tool definition and initial SDK prompt fixed. It uses
the following preselected controls so that each adjacent contrast changes
one factor. The model must request the data. The service renders only at
execution and returns a string under the same records key. A correct
response requires a completed run and at least one read. A definite answer
without a read counts as unsupported. Additional reads cost time and tokens.

| SDK arm | Standalone equivalent | Comparison |
| --- | --- | --- |
| G70 | G24a | One-hop aliases in triples |
| G71 | G24 | Remove the alias references only |
| G72 | G20 | Restate the direct triples in sentences |

A T/F/U error on a binding question is a proxy for reference difficulty.
A wrong letter alone cannot establish a misbound ID. Keep standalone and
SDK results separate. These are tests of synthetic evidence handling,
with no real parser or write access.

Run `node --test graph-data.test.mjs graph-forms.test.mjs` after setup.
