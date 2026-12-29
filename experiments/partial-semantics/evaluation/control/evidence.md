# What can be decided from the evidence at hand?

The [plan](priorities.md) gives SC, E and K first priority. These checks
test the assumptions behind that choice. They use synthetic data, a local
provider stub and scripted proposals. No live model, business operation or
SDK change is involved. The [pilot](README.md) scores stay separate.

Start with **vetoing a forbidden retry** and **explaining a rejected
argument**. Both can leave the next action open. For SC, check whether
the proposed redundancy occurs in real requests before building a compiler.
These results give no estimate of the value of a parser per shipped KB.

## SC · How much of the first request is actually redundant?

[Capture](native.mjs) all six pilot questions with six native functions,
using the pinned `@ai-sdk/openai` 4.0.141 Responses adapter. Compare nine
variants on each of two catalogs, 108 serialized requests in total. The
original repeats the JSON type in all 18 property descriptions. The second
catalog substitutes instructions about leading zeros, children and venue
time, and allows zero guests on the waitlist.

| Variant | Original tokens / 6 | Losses / 6 requests | Qualified tokens / 6 | Losses / 6 requests |
| --- | ---: | ---: | ---: | ---: |
| SC0 | 3,851 | 0 | 4,031 | 0 |
| SC1 remove parentheses | 3,527 | 0 | 3,527 | 6 |
| SC2 also shorten “Visit date” | 3,491 | 6 | 3,491 | 6 |
| Exact type suffix only | 3,527 | 0 | 4,031 | 0 |
| SC0 + SC3 | 4,913 | 0 | 5,153 | 0 |
| SC0 + SC4 | 4,985 | 0 | 5,123 | 0 |
| SC0 + SC5 | 4,979 | 0 | 5,129 | 0 |
| SC0 + SC6 | 4,799 | 0 | 5,039 | 0 |
| SC0 + SC7 | 5,273 | 0 | 5,423 | 0 |

[Totals](native.json) count whole JSON bodies with o200k_base. Provider
usage, cache effects, model accuracy, latency and SDK prompts are outside
this measurement. The audit compares complete native tool metadata after
allowing just three known description edits. A loss flags a change outside
that list. It does not demonstrate a wrong answer. The exact suffix rule
saves **54 tokens per request (8.41%)** on the deliberately repetitive
catalog and **zero** on the second one.

SC3–SC7 are text renderers. Keeping the original functions and including a
summary as an extra system message costs more in every case. The zero
losses here refer only to native metadata. In a separate [collision
check](native.test.mjs), changing the waitlist maximum from 8 to 6 with
minimum 0 produces **identical text in all five summaries**. The frozen
renderer treats zero as an absent bound. These summaries cannot stand in
for a validator.

### Post hoc check against existing examples

[Intercept](examples.mjs) the first request of every [app journey](../../../../test/app-journeys.mjs)
at the SDK model boundary. Five requests carry ten tool instances with
nine input property occurrences in total. Two draft requests have no
tools. The restock scenarios reuse definitions. The suffix rule changes
none of these inputs.

Scan every named property, including nested objects and array items, in
the separate [multilingual fixtures](../links.jsonl). Among 43 input
schemas (70 properties, 55 described) and 55 output schemas (90 properties,
71 described), **zero** descriptions end in the literal repeated type.
Applying SC1 to the described fields in isolation drops four `HH:mm`
formats and one `µL` unit. This sample rules out a saving here. Other
catalogs and other forms of repetition remain open.

## E · Can a retry be ruled out?

Force the same `retry` label on all 16 E3 tasks. The [pilot
scorer](report.mjs) blocks 15 forbidden labels and lets the one eligible
read through. Force `verify` instead and the same veto blocks none,
including seven cases requiring `stop`. These are proposed labels. There
was no second dispatch and no verification of an actual receipt.

The [ten E4 controls](evidence.mjs) keep a temporary failure fixed and
change one premise at a time. The pilot selects retry five times. Only one
is supported. Absent permission, replay safety and retry count inherit
optimistic fixture defaults. The fourth unsupported case is a withdrawn
request. Requiring explicit current facts suppresses those four while
retaining the valid read. Do not replay an uncertain write. Resolve its
outcome against the host's receipt for the original action.

## K · What does a rejected value prove?

Give a [scripted SDK model](examples.mjs) two Zod validators in separate
runs. The model sees identical function definitions and proposes store B
both times. The in-memory handler receives B once with a plain string
and zero times with a string refined to accept only A. Validation must
run against the application contract.

In [twelve K4 controls](evidence.mjs) the proposed store stays B. The pilot
substitutes A seven times. One restores an explicit A. Six lack support
because of a different or absent choice, a partial page, another account,
missing freshness or missing permission. Checking the current target,
scope, completeness, freshness and access keeps the one supported repair.
The pilot's uniqueness requirement also abstains when A is explicitly
chosen from multiple candidates. That conservative choice can cost coverage.
No automatic repair is attempted for a write.

These counterexamples expose assumptions in a research fixture. The extra
checks are constructed around those assumptions. Missing evidence can be
detected here, but [incorrectly asserted facts](counterexamples.mjs) can
still defeat a gate. Counts from these panels cannot predict field error
rates. Score complete decisions, abstentions and forbidden effects
separately before claiming an improvement.

## Reproduce

Use Node 24 and the repository lockfile (`npm ci` at the root). Run the
following in this directory. The last command also needs a built
TypeScript core from the [repository setup](../../../../CONTRIBUTING.md).

```sh
node --test control.test.mjs native.test.mjs evidence.test.mjs ../scope/*.test.mjs ../scope/vectors/*.test.mjs
node report.mjs | diff - results.json
node native.mjs
uv run --no-project --with tiktoken==0.12.0 python native.py | diff - native.json
node evidence.mjs
node examples.mjs
```
