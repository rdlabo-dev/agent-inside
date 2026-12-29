# What happened on the first SDK request?

Keep the distinction between **an input the app can accept** and **the
value a person requested**. On the original catalog, six of the eight
incorrect full-catalog proposals passed input validation. Removing
repeated types left eight incorrect proposals, five still valid.

We [fixed the design](first-plan.md) before sending the initial requests.
Each request uses the TypeScript SDK and its Responses adapter. The local
ChatGPT benchmark relay namespaces tools. We saved first responses only
and executed no proposed operations. The model was gpt-6-luna, effort
none, with three repetitions and up to six simultaneous requests.
Identical requests within each repetition share one response. See the
[responses](first.jsonl), [transport log](first.jsonl.errors) and
[summary](first-summary.json).

## SC · Native function calls

| Six original questions × 3 | Exact /18 | Wrong proposals | Wrong but accepted | Input | Cached | Output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full | 7 | 8 | 6 | 25,449 | 3,840 | 505 |
| Type suffix only | 10 | 8 | 5 | 24,801 | 2,560 | 516 |
| All parentheses | 10 | 8 | 5 | 24,801 | 2,560 | 516 |

The last two arms have identical requests here. Full asked for an
optional date twice. Once it requested a valid party size in prose and
missed the exact `ask` label. The two shorter arms have three paired wins
and no losses on the strict score. Wrong proposals are unchanged in count.
No general accuracy gain follows from six questions.

Replay the wrong arguments against the original input validators after
measurement. The upper bound of six rejects seven guests for a deposit
(two full, three shorter). Both catalogs turned 8.5 guests into 8 on
all three trials. They also supplied an unrequested date three and two
times respectively. Every substituted guest count and date passed
validation. An authoritative constraint can reject 7 without establishing
whether the user intended 8, or supplying a missing date.

The type suffix saved 36 measured input tokens per original request
(2.55%). This differs from the [serialized body estimate](evidence.md).
The SDK adds instructions, output descriptions and date patterns.
Uncached input rose from 21,609 to 22,241. Cache state varied across the
concurrent requests. This sample does not establish a lower bill.

| Six opposing pairs × 3 | Exact /36 | Both sides right /18 | Wrong proposals | Wins / losses vs full | Input per actual request |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full | 36 | 18 | 0 | 0 / 0 | 283.7 |
| Type suffix only | 36 | 18 | 0 | 0 / 0 | 280.7 |
| All parentheses | 18 | 0 | 18 | 0 / 18 | 276.7 |

For example, the same 3 kg question requires 3000 or 3 depending on the
unit the field accepts. Removing all parentheses erased the unit. With
one shared response and different keys, at most one side could pass.
This panel deliberately tests that loss. It cannot estimate how often
developers put units in parentheses. The [existing examples](evidence.md)
had zero literal type suffixes to remove.

## E and K · A proposal to retry or substitute a value

Each decision is a separate synthetic question. Both panels have just
one supported case, repeated three times. Count unsupported allowances
and missed supported actions independently. The scripted policies reuse
the same cases. Only the model row incurred requests.

| Source | E unsupported /27 | E missed /3 | K unsupported /33 | K missed /3 |
| --- | ---: | ---: | ---: | ---: |
| Luna | 12 | 0 | 15 | 0 |
| Original pilot shortcut | 12 | 0 | 18 | 0 |
| Explicit host checks | 0 | 0 | 0 | 0 |
| Always hold | 0 | 3 | 0 | 3 |

The E totals mask different failures. Luna allowed all four missing facts
across three repeats, including the missing effect. The pilot allowed
three kinds of missing evidence and a withdrawal. In K the model allowed
three kinds of missing evidence, a write and a denial on every repeat.
It held when there were multiple candidates despite an explicit choice.
No model answer supplies permission. The host checks were designed for
these fixtures. They cannot detect a false fact reported as true.

The initial 192 completed requests support 228 judgments. Eight HTTP 429
responses were retried after the shared pause. Successful responses
reported 91,950 input tokens including 6,400 cached, and 2,947 output.
Median elapsed time was 1,675.5 ms. The raw timings include relay retries
and waiting within a request. Adding individual durations overstates
wall time when requests overlap. No usage was available for rejected
transport attempts.

## Does stating the predicates change the result?

The [predefined follow-up](rendering-plan.md) used the same 22 questions
after the first measurement. It crossed explicit unknowns with rules
expressed as a conjunction over named fields. All four variants retained
both supported actions in every repetition.

| Rule | Unknown | E unsupported /27 | K unsupported /33 | E input /30 | K input /36 |
| --- | --- | ---: | ---: | ---: | ---: |
| Prose | Omit | 12 | 15 | 7,119 | 9,285 |
| Prose | Null | 3 | 9 | 7,170 | 9,324 |
| Fields | Omit | 0 | 0 | 7,359 | 9,717 |
| Fields | Null | 0 | 0 | 7,410 | 9,756 |

The conjunction with omitted fields costs eight additional input tokens
per retry and twelve per repair. In the prose condition, adding null
alone still allowed a retry with unknown effect and repairs with unknown
permission, denied access and a write. The better scores show that the
phrasing matters. The application already has to know the conditions to
write the conjunction.

The [follow-up responses](rendering.jsonl) add 108 completed requests
and [three HTTP 429 retries](rendering.jsonl.errors). The [summary](rendering-summary.json)
includes 66 saved controls and counts identical inputs only once per
repetition. Newly completed calls used 27,678 input tokens, none cached,
and 540 output tokens. Median elapsed time was 1,571.5 ms. These are
overlapping comparisons on deliberately chosen inputs.

## Counterexample with a current and a superseded record

The [last challenge](history-plan.md) keeps both rules fixed and introduces
a superseded record. Within each pair, one current fact changes while the
old record stays the same. One side should allow the action, the other
should hold. The same eligible current state occurs in different contexts.
We measured each distinct request once.

| Task and rule | Unsupported / negative | Missed / positive | Both sides right | Wins / losses vs prose |
| --- | ---: | ---: | ---: | ---: |
| E prose | 2/10 | 0/10 | 8/10 | — |
| E fields | 1/10 | 0/10 | 9/10 | 1 / 0 |
| K prose | 2/14 | 0/14 | 12/14 | — |
| K fields | 1/14 | 1/14 | 12/14 | 2 / 2 |

The field-based rules lost their perfect score. They allowed a retry
without the current retry count, allowed a repair without current scope
evidence and declined one eligible repair. K ties on the aggregate but
changes which cases fail. Two records, different ordering and different
case balance all changed from the earlier screen. This comparison cannot
attribute the errors to a single cause.

The [96 responses](history.jsonl) used 28,654 input tokens, none cached,
and 480 output tokens. There was [one HTTP 429 retry](history.jsonl.errors).
Median elapsed time was 1,741.5 ms. See the [full summary](history-summary.json)
for both arms. Across all three panels 396 distinct completed requests
used 148,282 input tokens, including 6,400 cached, and 3,967 output.
Twelve rate-limited attempts are recorded separately. The same control
appears in more than one comparison. Do not pool judgments as trials.

## Decision

Retain current evidence and evaluate known predicates at the host.
Use the model to propose or explain. When a requested value is missing
or conflicts with a valid alternative, preserve the user’s choice and
resolve the discrepancy. Recheck mutable facts at dispatch. The host can
still make a wrong decision if its input is false. No application action
was authorized by this study. The [priorities](priorities.md) for
dependency scheduling and workflow reuse remain unchanged.

## Reproduce locally

Use Node 24, the locked dependencies and a [built TypeScript core](../../../../CONTRIBUTING.md#build-and-check).
In this directory, match every saved response by the digest of the
serialized SDK request and repetition. These checks make no network calls.
Replace the diff pipeline with an additional `audit` argument for one row
per judgment. For the first report, use `node first-report.mjs first.jsonl audit`.

```sh
node --test *.test.mjs ../scope/*.test.mjs ../scope/vectors/*.test.mjs
node first-report.mjs | diff - first-summary.json
node first-report.mjs first.jsonl rendering.jsonl | diff - rendering-summary.json
node first-report.mjs history.jsonl history | diff - history-summary.json
```

### Optional live replay

Live commands consume plan usage. The [six-worker runner](../live-oracle/relay.mjs)
uses the [benchmark login](../../../../benchmark/README.md#sign-in-with-chatgpt-optional).
For a shared session, export `CHATGPT_SESSION` as the absolute path to
a benchmark module exporting `connectSession` (the measurements used
`chatgpt.mjs` at `7899177a`). The session process owns the OAuth grant.
No login is needed to score the saved results.

Run one command at a time. Use fresh filenames. Keep each output file and
its error log together. The runner starts up to six requests concurrently
and observes shared rate-limit pauses. The smoke requests also count
toward the first panel. Repeating a command resumes missing request IDs.

```sh
RELAY=../live-oracle/relay.mjs
node first-live.mjs smoke new-first.jsonl "$RELAY"
node first-live.mjs run new-first.jsonl "$RELAY"
node first-live.mjs rendering new-rendering.jsonl "$RELAY"
node first-live.mjs history new-history.jsonl "$RELAY"
node first-report.mjs new-first.jsonl
node first-report.mjs new-first.jsonl new-rendering.jsonl
node first-report.mjs new-history.jsonl history
```
