# Eight offline oracle experiments

The strongest next live test is **which clarification to ask first**. In
the three-preference simulation, planning the questions eliminated 688
of 4,848 turns without losing an answer. Stopping at zero immediate
information gain lost 352 answers. These are exhaustive counts for a
small synthetic space, with no estimate of real traffic frequencies.

This experiment adds no runtime code, configuration, calls or dependencies.
User and developer workflows stay unchanged. See the [research links](README.md#other-candidates-beyond-the-24-operations)
and [machine-readable results](decisions.json).

## Reproduce

From this directory on Node 22 or 24, run

```sh
node --test probe.test.mjs decisions.test.mjs limits.test.mjs
node decisions.mjs | diff - decisions.json
node decisions.mjs audit > decisions.jsonl
```

The last command emits 25,788 method evaluations (8,948 original and
16,840 [additional evaluations](#limits-and-failure-cases)) including every failure,
with inputs, gold, output, outcome and applicable path or text. Group by
suite and id for paired comparisons. Measured on Node 24.17.0. There are
no network requests, writes to an app or model calls. No live token,
latency, parser coverage or model accuracy claims follow from these tests.
Only the rendering panel has localized text. The other seven start with
language-independent meaning supplied by the oracle.

## 1–5. When can the harness commit to an interpretation?

The first five studies simulate decisions on small fixed synthetic inputs.
A correct hold means indeterminate truth or a required handoff. A miss
withholds a determinate result. An overclaim acts on unresolved evidence.
Wrong means a definite answer contradicts the reference. These are decisions
on supplied facts, never authorizations for an actual side effect.

| Study and method | Right answer | Right hold | Miss | Overclaim | Wrong |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 Flatten every negative to none | 26 | 15 | 6 | 15 | 19 |
| Apply negation to its operator | 51 | 30 | 0 | 0 | 0 |
| 2 First mention pays | 7 | 0 | 0 | 11 | 9 |
| Use sender and receiver | 16 | 11 | 0 | 0 | 0 |
| 3 Accept the premise | 3 | 0 | 0 | 4 | 4 |
| Check event only | 5 | 3 | 0 | 1 | 2 |
| Check event, identity and revision | 7 | 4 | 0 | 0 | 0 |
| 4 Copy last frame | 4 | 1 | 0 | 7 | 1 |
| Last allowed read | 5 | 3 | 0 | 5 | 0 |
| Unique read with no action conflict | 5 | 8 | 0 | 0 | 0 |
| 5 Latest mention | 3 | 0 | 0 | 6 | 4 |
| Most recent open question | 6 | 3 | 0 | 3 | 1 |
| Explicit live target or unique open question | 7 | 6 | 0 | 0 | 0 |

1. **Negation scope.** Given the operator, compare “not all”, “none” and
   “not exactly one” on all 27 three-room patterns. Truth tables over
   complete worlds supply gold. With one free, one booked and one unknown,
   the answers are true, false and undecided. Reject flattening. Keep scoped
   evaluation if the operator is reliable. This covers quantifier scope
   only. Lexical focus and natural-language recognition remain open.
2. **Semantic roles.** Given two transfers, mention order, sender position
   or an unknown role, compute one person's net change. Check against a
   signed ledger on 27 combinations. Reject direction from mention order.
   “A received 30 from B” reverses the sign. Keep directed arithmetic.
   An unresolved B/C transfer does not block A's balance.
3. **Presupposition.** “Why was A cancelled in revision 2?” The oracle
   supplies event status and a possible reason receipt. Reject an event
   check alone. It reused two unrelated reasons and ignored a conflict.
   Keep the receipt join. A confirmed cancellation can have an unknown
   cause. Only explicit contrary evidence warrants correcting the premise.
4. **Ellipsis.** Given “and tomorrow?” as a date substitution and candidate
   prior frames, retain party size, venue and predicate. Reject even the
   latest allowed read when alternatives disagree. A rejected proposal
   cannot supply arguments. A competing booking action blocks automatic
   continuation. This conservative guard needs testing on real conversations.
5. **Question under discussion.** Given open, close, aside, reset and
   explicit return events, resolve a follow-up to an ID. Reject a simple
   stack. With A and B open, returning explicitly to A overrides recency.
   After a reset, referring to abandoned A requires clarification. The
   oracle supplies the discourse events. It never supplies the final ID
   for an unmarked fragment.

These baselines isolate possible failure mechanisms. They are deliberately
simple controls. Passing these fixtures does not show improvement over the
current SDK or a live model. Keep the guarded rules for paired model testing
and reject the shortcuts for automatic use in this domain.

## 6. Short referring expressions

Given a target index among three disclosed records, try each nonempty subset
of city, gate and name. Score the identity a recipient can resolve. The
index itself is never in the label. Five lists give 15 targets.

| Label | Resolved | Correct holds | Missed | UTF-8 bytes emitted |
| --- | ---: | ---: | ---: | ---: |
| Unique name only | 2 | 2 | 11 | 16 |
| All public attributes | 13 | 2 | 0 | 368 |
| Shortest unique subset | 13 | 2 | 0 | 130 |

Reject name alone. Compare bytes only at equal coverage. The shortest
subset saved 238 bytes on the same 13 targets. Two records coincide on
all disclosed attributes, so both methods must hold. Keep this as a
candidate for small lists. The search considers seven subsets here and
grows exponentially with attribute count. Uniqueness within a list does
not guarantee a person recognizes the label outside that list.

## 7. Clarification order

The oracle gives a truth table mapping three binary preferences to the
answer. Only the user simulator knows the actual preferences. Enumerate
all 256 truth tables and all eight users per table. Each allowed question
reveals one bit and costs one turn. Users are equally likely. Stop when
all remaining answers agree. Ties follow bit order 1, 2, 4.

| Strategy | Answered / 2,048 | Total turns | Three-turn paths |
| --- | ---: | ---: | ---: |
| Fixed order with early stopping | 2,048 | 4,848 | 1,024 |
| Require positive information gain | 1,696 | 3,568 | 480 |
| Greedy gain, allow zero | 2,048 | 4,336 | 768 |
| Minimum total turns over the tree | 2,048 | 4,160 | 592 |

Reject the positive-gain gate. When the answer is XOR of the first and
third bits, either alone reveals zero information, yet two questions
suffice. Reject a claim that greedy is always optimal. For answers
[1,1,0,1,1,0,0,0] in world order 0 through 7, greedy needs 20 turns
across eight users and the planned tree needs 16. Keep both as live
candidates. The exhaustive planner saves 14.2% versus fixed and 4.1%
versus greedy. Worst case stays three. The toy code enumerates subtrees
for comparison and does not benchmark a production planner. Different
priors, costs, privacy or permission restrictions change the problem.

## 8. Canonical language versus structural compression

Render all combinations of two rooms, two states, two dates and two evidence
types in four languages. For each string, count how many source records
produce it within the language. The structural controls repeat English
keys or values for the same 16 records. A collision makes exact recovery
impossible from that string alone. Uniqueness guarantees no collision
within this corpus, without establishing human or model understanding.

| Representation | Unambiguous / 64 | Total UTF-8 bytes |
| --- | ---: | ---: |
| JSON object | 64 | 4,192 |
| Ordered array with pre-shared schema | 64 | 2,016 |
| Array with column order repeated each time | 64 | 3,680 |
| Room and state | 0 | 1,120 |
| Add date | 0 | 1,560 |
| Add date and evidence qualifier | 64 | 2,296 |

Reject the two shortest phrases when both date and evidence matter.
“部屋 A 今日 空室” collapses observed and estimated availability. Keep
“部屋 A 今日 空室 (推定)” as a compact candidate. The bare array wins on
bytes when its schema is shared. Repeating the header reverses that
ordering. Defer choosing a model-facing format until a controlled live
run includes schema transmission, output tokens and answer quality.

## Follow-up decision

Start with the same real requests under the existing harness and one
oracle intervention at a time. Freeze model and trials, include fallback
and clarification costs, and retain regressions by language. Compare
task success, total input plus output tokens and end-to-end time. Reject
a path that leaks a field, carries a rejected proposal into a call or
changes a consequential action. Simulated turns and byte counts cannot
settle the deployment decision.

## Limits and failure cases

### What if the user will answer only one or two questions?

Replay the same 2,048 cases per cap. Truncate each existing tree at the
cap and withhold any unresolved answer. The budget planner instead maximizes
the number of worlds with a definite answer within the cap, then minimizes
total questions, including questions on unresolved paths. Each world has
equal weight. The test independently enumerates all first questions and
both follow-ups, including stopping on either branch.

| Policy | Answers at cap 1 | Questions | Answers at cap 2 | Questions |
| --- | ---: | ---: | ---: | ---: |
| Fixed | 256 | 2,032 | 1,024 | 3,824 |
| Greedy gain | 512 | 2,032 | 1,280 | 3,568 |
| Truncated minimum-turn tree | 512 | 2,032 | 1,456 | 3,568 |
| Plan within cap | 512 | 944 | 1,456 | 3,280 |

The truncated minimum-turn tree already achieves maximum coverage here.
Planning within the cap saves 1,088 and 288 questions respectively with
zero wrong answers. In a parity task requiring all three bits, even two
questions cannot settle the answer. The planner immediately holds. This
assumes partial progress has no value after the cap. Unresolved cases
count as misses because each simulated user has a definite answer.

### Can the recipient recover the target?

On six additional targets, the original shortest label for the city
`A gate=B` becomes `city=A gate=B`. The reader selects a different row
with city A and gate B. Raw labels resolve three correctly, misdirect one
and hold twice. Minimizing the serialized JSON object instead resolves
all four distinguishable targets and holds on both duplicates (69 bytes
versus 40 for raw labels). Reject unescaped labels for arbitrary values.
These fixtures include quotes and a newline. Neither method uses row IDs
as labels.

### When does a shared header pay off?

Group consecutive facts within each language, separating records by one
newline with no trailing separator. Charge the labeled tuple header once
per batch. Decode each batch into ordered facts with a fixed reader for
each format. All three recover all 64 facts at each size.

| Facts per batch | JSON lines, bytes | Labeled tuples, bytes | Qualified phrases, bytes |
| ---: | ---: | ---: | ---: |
| 1 | 4,192 | 3,680 | 2,296 |
| 2 | 4,224 | 2,880 | 2,328 |
| 4 | 4,240 | 2,480 | 2,344 |
| 8 | 4,248 | 2,280 | 2,352 |
| 16 | 4,252 | 2,180 | 2,356 |

Include both single records and batches in any live comparison. Tuples
first win at eight among the sizes tested across all four languages
combined. The phrase reader assumes the given vocabulary and single-word
room names. Reader code and prompts are excluded from the byte counts.

### Can multiple receipts establish a cause?

Cross seven receipt lists and their distinct reversals with three event
states (36 cases). Ignore unrelated targets, stale revisions and absent
reasons. Choosing the first linked reason makes three unsupported claims
when staff and weather conflict, including a two-to-one majority. Requiring
agreement yields 11 correct responses and 25 correct holds. Repetition
does not resolve a conflict. This assumes equal authority with no explicit
supersession between receipts.
