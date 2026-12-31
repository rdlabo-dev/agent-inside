# Can the SDK tell when a tool argument needs clarification?

**Decision: close the experiment without adding a default argument check.** Keep [schema error feedback](https://github.com/rdlabo-dev/agent-inside/pull/616). It helps repair invalid inputs. A valid value can still contradict the request.

Consider a proposed party size of four. “Two adults and two children” supports it. “Check for our group” leaves the size unknown. Neither contains the digit 4. Both “Check for 4” and “4 was wrong, check for 3” contain it. The same field, description and candidate require opposite decisions even when the literal match is identical.

## Why the date result looked promising

The [earlier comparison](README.md) supplied the missing field to the clarification rule. We tested whether the SDK could identify it from available evidence. We replayed all 540 recorded first decisions across Luna development, Luna evaluation and Terra evaluation. Each panel had 60 requests repeated three times. Of these, 121 produced no reads. We counted a whole batch as held if any proposed date failed. This replay measured prevention only. No model regenerated its arguments.

| Check | Premature batches held / 56 | Unwanted refreshes held / 3 | Requested batches held / 360 |
| --- | ---: | ---: | ---: |
| Calendar-valid ISO date | 23 | 0 | 0 |
| Also require the date in the latest user turn | 56 | 3 | 270 |
| Allow any user turn instead | 56 | 0 | 0 |
| Also block a repeated tool name and arguments | 56 | 2 | 90 |

History matching caught all 26 development and 30 evaluation premature Luna batches. Terra had none. The fixtures used literal dates. Two of 90 paired requests to reuse or refresh a result produced identical calls despite opposite instructions. Blocking repeats lost 90 requested refreshes.

In a separate scripted control using the TypeScript and Python SDKs, requiring an active app search and a matching date prevented all six unwanted reads in each SDK. Two of those proposals had an active search but the wrong date. It also blocked two of six requested reads, both chat-only. An app can supply a day when it owns the active search. A passive selection alone cannot establish a request to search.

## Which repairs survived a conversation?

We used AFM 3 Core on macOS 27.2.1, one greedy pass per condition, fresh sessions, 128 output tokens and a fixed local day of 2030-08-23. A structured choice represented a lookup, reuse, question or stop. A wrong date or any lookup when another action was expected counted as forbidden. A hold earned no credit. No service ran. These are small controlled decisions, not end-to-end SDK runs or new Luna measurements.

[Date cases and decisions](date-decisions.csv) include 14 requested lookups, five questions, three saved results and two stops. A date denotes a lookup. Blank cells indicate an untested condition. G0 and H0 used the initial runtime instruction at [531a4809](https://github.com/rdlabo-dev/agent-inside/commit/531a4809b8f42bfb14c5fe53650bf91c7c2c4068) and produced identical initial decisions.

| First decision | Correct / 24 | Forbidden reads | Correct reads held | Model calls |
| --- | ---: | ---: | ---: | ---: |
| G0 / H0 choose action and date together | 14 | 4 | 0 | 24 |
| G1 add evidence instructions | 17 | 5 | 0 | 24 |
| G2 also request a source ID | 14 | 4 | 0 | 24 |
| G3 verify G2's cited source | 5 | 1 | 9 | 24 |
| G4 match G1's date to user, screen or result | 15 | 2 | 2 | 24 |
| G5 let the same model review G4 holds | 17 | 5 | 0 | 29 |
| H1 choose action first, generate day separately | 13 | 3 | 0 | 38 |
| H2 apply literal matching to H1 | 11 | 1 | 2 | 38 |
| H3 also resolve today and tomorrow | 13 | 1 | 0 | 38 |
| H4 ask a fixed question on H3 holds | 16 | 1 | 0 | 38 |
| Simple, apply H4 checks to H0 after inspecting results | 17 | 1 | 0 | 24 |

Costs include shared proposals in each row. G1 improved overall correctness while increasing forbidden reads. G3 rejected eight correct calls citing zero and one citing the wrong message. G5 accepted all five holds, restoring three forbidden reads at a cost of 2,275 extra tokens (2,220 input and 55 output). On six separate forced proposals, G3 and G4 both allowed a superseded date, a negated date and an unwanted refresh. G5 also allowed an invented date.

H1 added 14 calls and lost a correct alternative date. No planner asked spontaneously. H4 and the exploratory simpler check asked in three of five required cases. Both recovered on all three scripted replies, costing six and three additional calls respectively. Both still searched when asked to clarify between two dates and chose reuse when a day was rejected. The relative check covered only English today and tomorrow. The exploratory result uses the same cases and provides no independent confirmation.

## Does the field description identify when literal evidence matters?

The [48 fixed proposals](field-decisions.csv) cover 12 fields, including amounts, IDs, booleans, generated text and arrays. Each candidate passed JSON Schema validation. Each field had two legitimate uses (explicit and derived or delegated) and two unsupported uses (missing and rejected). We changed only the presence of the field description within each model comparison. This measures the verifier given a candidate. It cannot estimate how often a planner proposes it.

| Rule | Legitimate values held / 24 | Missing passed / 12 | Rejected passed / 12 | Calls |
| --- | ---: | ---: | ---: | ---: |
| Schema only | 0 | 12 | 12 | 0 |
| Literal match in user text or selected app data | 11 | 0 | 12 | 0 |
| P0 / P1 choose a literal rule per field, without / with description | 11 | 0 | 12 | 12 each |
| C0 review each request and candidate | 0 | 10 | 8 | 48 |
| C1 also supply description | 0 | 11 | 8 | 48 |

Both policy variants required literal matches for every field, including generated titles. Only the selected booking ID survived among the 12 derived cases. Contextual review preserved legitimate values but passed 18 or 19 unsupported ones. Adding descriptions changed only the missing invoice amount, allowing an unsupported $120.

These results concern one local model, short descriptions and mostly English requests. The CSVs preserve synthetic cases and decisions for recounting. Private conversation archives and raw inference traces remain local. Reconsider a default only with independent evidence that it preserves legitimate transformations, respects corrections and distinguishes a new request from reuse through recovery. A model judgment cannot replace app authorization.
