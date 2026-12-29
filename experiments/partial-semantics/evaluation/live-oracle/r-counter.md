# Does a unique label survive display?

The [R study](r.md) checks exact public values. A counterexample arises
when a list displays both `007` and `7` as `7`. Name alone no longer works.
If another record also shares the selected gate, the name and gate can
still identify the right row together. If all displayed attributes match,
even a full description must be withheld.

Run `node --test r-counter.test.mjs`, `node r-counter.mjs` for the counts
and `node r-counter.mjs audit` for all 462 method decisions. This offline
panel measures declared app behavior. No participants rated the labels.
It cannot establish how often people recognize a record.

## Matched contrasts

The selected record and two public peers stay fixed while the app changes
how it compares names. Each pair has an exact-string display and one
specific display rule.

| Names | App display rule |
| --- | --- |
| Atlas and ATLAS | Lowercase |
| Café and Cafe followed by a combining acute accent | Unicode NFC |
| Ａ棟 and A棟 | Unicode NFKC |
| 青 and 空 separated by two spaces or one | Trim and collapse whitespace |
| 007 and 7 | Strip leading zeroes from decimal strings |

Add a pair of identical Trio names under exact display. For each of the
eleven settings, vary whether a gate, a combination or no other field
can distinguish the target after a name collision. Cross those three
layouts with two instructions. The name can be familiar but optional,
or the user can explicitly require it. The resulting 66 cases exercise
few independent structures. Counts are diagnostic, with no estimate of
deployment frequency. Selection markers and fees cannot identify a row.

## Outcomes

| Method | Identified | Correct holds | Ambiguous | Required name missing | Excess holds | Label bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Minimum UTF-8 JSON bytes | 33 | 2 | 22 | 9 | 0 | 1,060 |
| Fewest raw fields | 32 | 2 | 20 | 12 | 0 | 1,070 |
| Prefer familiar name on raw ties | 33 | 2 | 30 | 1 | 0 | 1,076 |
| Use actual display, prefer name on ties | 48 | 12 | 0 | 6 | 0 | 1,058 |
| Apply every transformation and include required name | 44 | 12 | 0 | 0 | 10 | 1,208 |
| Use actual display and include required name | 54 | 12 | 0 | 0 | 0 | 1,149 |
| Full label, check actual display | 54 | 12 | 0 | 0 | 0 | 2,500 |

The first method reuses the quoted [scope comparison](../scope/choices.mjs).
The next five reuse R3 or R5 with public fields ordered city, gate, name.
The last method independently checks the full displayed tuple. A label
matching several rows counts as ambiguous before scoring name omission.
No output uniquely selected the wrong row. Emitted bytes count compact
JSON label fields only. A hold contributes zero. Only the last two methods
succeeded on the same 66 cases, including twelve required holds.

**Reject raw uniqueness as sufficient for display.** Preferring the
familiar name on ties can choose the field that collapses. Blindly applying
every transformation loses ten valid labels when the app preserves exact
names. A known comparison rule and explicit field requirements suffice
on these fixtures. The host would need to supply the actual comparison
semantics. The results provide no evidence for adding these transformations
to a language parser or silently changing user identifiers.
