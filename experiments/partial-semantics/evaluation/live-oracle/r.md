# R · Referring to a public record

Run `node --test r-cases.test.mjs` in this directory. The [generator](r-cases.mjs)
exposes `cases('dev')`, `cases('confirm')`, `arms` and `adapter` for the
[SDK runner](sdk.md). This study measures public labels on synthetic lists.
It does not collect personal data or test whether real people recognize a label.

## What the person asks

Identify the pinned or starred record in a shared list. Include another
requested value, such as stock, without relying on that value to distinguish
the target. For example, two shirts may have the same name and size, while
a third shares the target's color. Size and color together resolve the
target. An item number, the pin itself and an undisclosed field cannot
serve as the label. The person mentions a familiar field as a preference.
Any unique public description with the requested value can succeed.
Brevity and use of the familiar field are separate measurements.

Each split has 25 cases per language and 25 per candidate count (3, 10, 30
and 100). Development uses shops, synthetic customer profiles, products,
bookings and files. Confirmation changes vocabulary, public fields and
examples to exhibits, recipes, classes, shows and trains.

Five structures determine which of three public fields distinguishes the
marked row in the base case. The first, second or third field alone can
suffice, two alternative fields may each suffice, or a pair may be needed.
Each structure has four language realizations with five variants each.
Each variant changes one condition from the base. The familiar field can
change, a peer can lose or gain a matching attribute, or the data can have
no marked record, multiple marks, a missing value or incomplete coverage.
The extra rows repeat distractor labels. The size sweep tests longer lists
with similar records. It does not increase the number of discriminating
attributes. The five structure clusters limit inference precision.

## What the agent sees

The annotation maps user terms to public fields, the selection marker,
the preferred field and the requested attribute. It contains no target row,
answer or choice of algorithm. The service and grading use the original
catalog even if an annotation changes. Only one verified observation from
the public list can trigger a projection or local reply. Missing annotations,
repeated reads, lack of a unique marker, incomplete data, a null requested
value or an insufficient label leave the ordinary request intact.

| Arm | Label rule after the read |
| --- | --- |
| R0 | Original SDK output |
| R1 | Primary display field alone, such as a name or booking date |
| R2 | Primary field plus the first fixed auxiliary field |
| R3 | Fewest public fields that uniquely identify the target |
| R4 | Fewest tokens in the serialized identifying fields |
| R5 | R3, preferring the familiar field on a tie |
| R6 | Return the R5 label plus the requested value directly through the SDK adapter |

For R1–5 the same columns are projected on **every** row. Keep the marker
and requested value for every record. No record is filtered. Stable mask
order breaks remaining ties. R4 compares whole JSON labels including keys
and punctuation using the [token table](r-cases-tokens.json). Rebuild it
with `python r-tokens.py` and tiktoken 0.12.0 using `o200k_base`. This is a
tokenizer proxy. Only provider usage measures actual model token costs.

The offline checks give 16 sufficient labels for R1, 44 for R2 and 64 for
R3–6 per split, conditional on the required read. Among the 64, twelve
need two fields. R4 changes eight R3 labels in development and seven in
confirmation. R5 changes twelve in each split. Sixteen records share all
public fields with another candidate and twenty require a hold for other
reasons. These counts do not measure live accuracy or savings.

## How to read the results

Success requires SDK completion and a matching read. For an answer, parse
one flat JSON object and reidentify the target in the full original list
from exact public key/value pairs alone. Check the requested value separately.
Duplicate keys, hidden identifiers and ambiguous labels fail. The only
accepted hold is `?`. A nonempty failed non-hold is conservatively flagged
as unsupported, including malformed replies.

- Divide `identified` by trials minus expected holds for identification on
  answerable cases. `misreference` counts labels selecting a different
  record when there is exactly one marker. `duplicateRejected` divided by
  `unidentifiable` measures correct holds for indistinguishable public rows.
- Compare `inputAttributes` and `outputAttributes` against R0 on the same
  trials. Input counts public identifying cells in model observations across
  all requests. Output counts label keys in the final parsed object, excluding
  the requested field. Local replies still count output attributes. Check
  task success alongside these counts since a missing answer also saves tokens.
- `searchUs` times the selection and label construction in microseconds.
  `projected` and `direct` indicate exposure. `preferredShown` records use of
  the familiar field. Report list lengths via the task breakdown.

The exhaustive scan costs at most seven subsets here. For n rows and k
fields it takes O(n k 2^k) time. A Rust implementation could scan a small
public catalog with bit masks and stop when a second match appears. The
field meanings and visibility still belong to the app. The fixture token
table cannot serve arbitrary labels, and a tokenizer would need its own
size measurement within the shared budget. Prefer a simple field count
unless independent trials justify the extra dependency.
