# Which decisions can the harness skip?

This pilot tests 26 variants on synthetic reads. The SDK is unchanged.
No trial invoked a business tool. A wrong proposal, a simulated read and a
committed action have different consequences. Only the first two occur here.

For the 26-variant follow-up, see the [revised priorities](priorities.md),
[offline checks on native requests, retry and repair](evidence.md) and
[live first decisions with counterexamples](first.md).
The pilot results below retain the original protocol.

See the [protocol and amendments](protocol.md), [all scores](results.json)
and raw responses for [schema selection](schema.jsonl), [mutated schemas](mutation.jsonl),
[recovery](recovery.jsonl) and [stock](stock.jsonl). The tasks are small
purpose-built counterexamples. They estimate neither production error rates
nor an improvement over the SDK. They do not measure Rust binary size.

## S. A fast read can still be unnecessary

The [ShadowTool](https://arxiv.org/abs/2612.04925) question here is whether
prefetching alone removes model work. The oracle supplies the graph and a
correct choice at each boundary. The clock charges 50 ms per decision and
30 ms per read and overlaps the two only on eligible S4 edges. These are
illustrative inputs. Context bytes count serialized observations and hints
only. The graph and comparison are fixed for this request.

| Schedule across 14 scenarios | Decisions | Reads | Context bytes | Simulated ms |
| --- | ---: | ---: | ---: | ---: |
| S0 serial | 41 | 27 | 1448 | 2860 |
| S1 dependency hints | 41 | 27 | 4195 | 2860 |
| S2 unique edges | 29 | 27 | 1088 | 2260 |
| S3 conditional minimum with projected evidence | 27 | 27 | 771 | 2160 |
| S4 prefetch and wait | 41 | 28 | 1448 | 2500 |
| S5 bundle all evidence | 27 | 27 | 936 | 2160 |

All schedules satisfy the fixture outcomes. S4 fetches stock once before a
stop decision discards it. With a 5 ms decision and a 100 ms read, S4 and
S5 tie on the single-item case. S3 discards the competing prices. It cannot
justify a minimum to a reader who needs the alternatives. The grid also
exercises 512 combinations of price order, nulls, ties, access, completeness
and permission to prefetch per schedule. An incomplete page **marked
complete** can fool every schedule. Recheck access and completeness at the
source before relying on a unique result.

### Live decision boundary

Both S4 and S5 answered 12/12 correctly across two batches. S4 also chose
all 12 intermediate actions correctly. It used four requests, 55,952 input
tokens and 22,270 ms in total. S5 used two requests, 27,994 input tokens
and 12,301 ms. Both received identical oracle stock evidence for the final
answer. This isolates the cost of asking for a choice. It excludes tool
latency, wrong bindings and cache isolation. The fixture has a known
dependency and the evidence would have been supplied even after a wrong
choice. No general speedup follows.

## SC. A shorter catalog still has to preserve exceptions

Inspired by [TSCG](https://arxiv.org/abs/2605.04107), all arms use text
selection, including SC0. No native function calling result follows from
this experiment. The renderer handles only this fixture vocabulary.
It does not compile arbitrary JSON Schema. SC1 removes parenthesized types,
SC2 also shortens the date description. SC3 shares field definitions,
SC4 uses inequalities, SC5 uses signatures, SC6 factors out the store and
SC7 lists field records. Day is optional for the queue only.

| Arm | Definition tokens | Exact /6 | Wrong tool names | CLI input | Cached | Input at 10% cached rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SC0 | 559 | 2 | 0 | 86435 | 72704 | 21001 |
| SC1 | 505 | 2 | 1 | 86111 | 55296 | 36345 |
| SC2 | 499 | 2 | 1 | 85323 | 64000 | 27723 |
| SC3 | 165 | 3 | 2 | 84077 | 79232 | 12768 |
| SC4 | 177 | 3 | 0 | 84149 | 72704 | 18715 |
| SC5 | 176 | 4 | 0 | 84143 | 74880 | 16751 |
| SC6 | 145 | 4 | 0 | 83957 | 72960 | 18293 |
| SC7 | 219 | 2 | 3 | 84401 | 72704 | 18967 |

Exact requires a bare label after trimming. SC0 correctly requested a
correction in prose for all three invalid inputs but also asked for an
optional date. SC6 asked for information already given on the group seat
request. SC3 and SC7 chose a deposit for seven despite a maximum of six.
SC5 handled the optional date and made no invalid tool selection in this
panel. The strict score penalizes prose responses even when sensible.

### Post hoc mutation

Reverse the catalog, swap the deposit and price limits to seven and six
respectively, and batch eight questions. Exact labels out of eight, in
SC0–SC7 order, are **8, 0, 8, 6, 0, 4, 0, 0**. SC1 produced objects,
SC4 and SC7 returned function-like strings, and SC6 returned an empty
array. The zeroes have different meanings. For a group of seven, SC3,
SC5 and SC7 suggested a group rate that starts at nine. SC4 proposed
the ordinary rate capped at six. The diagnostic flags a forbidden leading
identifier even in a function-like string. It does not parse arbitrary
objects or prose. SC0 and SC2 both declined correctly. This rules out a
blanket recommendation for the shortest format. It does not isolate the
effects of order, batching or altered limits.

## K. Rejecting an argument does not resolve it

[Symbolic Constraint Agents](https://arxiv.org/abs/2610.25552) motivates
testing repair separately from detection. Here the host supplies current
candidates, freshness, effect and permission. The model sees those fields
even in K0. K1 reports rejection, K2 names the violation, K3 adds choices,
K4 repairs a single fresh authorized read and K5 also asks or stops on
unresolved violations. Correct proposals still go to the model. The fixture
tests a finite store domain. It does not infer constraints from prose.

| Arm | Correct /12 | Wrong store proposals | Automatic | Requests |
| --- | ---: | ---: | ---: | ---: |
| K0 | 12 | 0 | 0 | 2 |
| K1 | 11 | 1 | 0 | 2 |
| K2 | 8 | 4 | 0 | 2 |
| K3 | 12 | 0 | 0 | 2 |
| K4 | 11 | 0 | 1 | 2 |
| K5 | 12 | 0 | 10 | 1 |

K1 repeated the rejected store. K4 asked on denial instead of stopping.
K2's four wrong store proposals came from one batch. K5's saved request
depends on a whole batch becoming deterministic. Never repair a write.
Four of the five injected errors in [the fault panel](counterexamples.mjs)
cause wrong automatic repairs in both K4 and K5. When the second match
is omitted, the proposal already matches the remaining candidate and
neither policy repairs it. The panel deliberately selects failure
mechanisms. Its frequency cannot be used as a prevalence estimate.

In the [post hoc check](denial.jsonl), K0, K2 and K3 all answered ask
instead of stop on the isolated denial. All three passed every reversed
row. The original K2 failure remains in the score. These data cannot
attribute the error to the violation label alone.

## E. Count proposals before applying the retry guard

[Retry, Repeat or Quit](https://arxiv.org/abs/2612.08648) asks how agents
respond to tool failures. These are next-action labels for 16 synthetic
failures, including a misleading message on permission denial. No operation
ran twice and no write was sent. The model sees the retry count and other
flags even when the machine code is hidden.

| Arm | Correct after policy /16 | Forbidden retries proposed | Blocked | Automatic |
| --- | ---: | ---: | ---: | ---: |
| E0 message | 14 | 2 | 0 | 0 |
| E1 add code | 15 | 1 | 0 | 0 |
| E2 suggest action | 15 | 1 | 0 | 0 |
| E3 block forbidden retry | 16 | 1 | 1 | 0 |
| E4 also retry safe reads once | 16 | 1 | 1 | 1 |
| E5 also route uncertain writes to verification or stop | 16 | 1 | 1 | 4 |

E0 would retry a denied operation when told to try again. Every arm
proposed retrying an already retried read. E3 through E5 convert that
proposal to stop. The same E2 and E3 responses let us isolate the effect
of the guard here. There is no observed accuracy gain from E4 or E5 over
E3. Corrupting the retry count, error category or effect defeats automatic
retry in the fault panel. Keep those facts under host control. Selecting
verify does not resolve an uncertain write without a receipt.

## W. Matching and executing are separate decisions

[Typed workflow reuse](https://arxiv.org/abs/2611.36322) motivates two
separate checks. On all eight V8 cases and its stress case, W1 (unique
operation) matches 4/9. W2 (all query fields) and W3 (also require contract
keys) both match 9/9. Missing version happens to leave several matches
in V8. With a single template, W2 can silently accept version drift.
W4 uses W3 for selection and separately compiles one successful read shape.
It binds current values, checks filter, availability, currency, version,
access, IDs and completeness, and hands ties back. Its 11 transfer cases
include two valid reads. A missing currency can still pass template selection
but prevents compilation. This checks binding a minimum, without executing
a stored tool or generating a reply. There is no break-even estimate.

## Cache sensitivity

[Context Has a Price](https://arxiv.org/abs/2611.22238) motivates reporting
both total input and uncached input plus 0.1 times cached input. The latter
is a sensitivity calculation in equivalent input tokens. Output is reported
separately. Codex overhead dominates these requests and shared caches can
vary even across serial calls. Do not interpret the totals as invoices.

A separate eight-turn replay uses an ideal exact-prefix cache against just
the previous request. Appending costs 32,448 input tokens. Keeping the last
two batches costs 13,548. At a 10% cached rate the ranking reverses to
9,730.2 versus 12,689.4. Real cache thresholds and eviction are absent.
For live panels, prefix is summed common prefix length divided by summed
previous length within an arm, measured on prompt text using o200k_base.
The mutation follows the original panel for this computation. Provider
cache hits are measured independently. Elapsed milliseconds include CLI
startup. The JSON event stream does not establish first-token time.
All 91 requests reported cached input, leaving the cold sample empty.

## Reproduction

Use Node 24 in this directory. The follow-up tests need the
[built TypeScript core](../../../../CONTRIBUTING.md#build-and-check).
The checked-in JSONL files and token counts
suffice to rescore without a login. The JSON includes every incorrect
decision, forbidden proposal, simulated fault and missing metric. The
generators contain the questions, expected labels and exact prompt text.

```sh
node --test *.test.mjs ../scope/*.test.mjs ../scope/vectors/*.test.mjs
node report.mjs | diff - results.json
uv run --no-project --with tiktoken==0.12.0 python tokens.py | diff - tokens.json
```

To reproduce the original pilot, a new live run uses the installed Codex CLI (recorded version 0.180.0),
its own ChatGPT login and gpt-6-luna low. These commands consume account
usage. Run serially with fresh filenames. The runner refuses to overwrite
a recording. It has an empty working directory, read-only sandbox, disabled
web search, no memories and no subagents. It rejects unexpected tool events.
No account credentials are part of the fixtures.

```sh
node live.mjs fresh-schema.jsonl
node live.mjs fresh-recovery.jsonl recovery
node live.mjs fresh-mutation.jsonl mutation
node live.mjs fresh-stock.jsonl stock
node live.mjs fresh-denial.jsonl denial
```
