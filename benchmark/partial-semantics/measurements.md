# When does a measurement need a calculator?

**Describe what the number means before adding arithmetic.** The live
experiments below measured model answers. The [package check](#what-the-packages-actually-added)
measured whether a calculation reached the next request. Its hit counts
cannot tell us how often a customer would get a better answer.

## Describe the reading first

The live unit study used two models, `gpt-6-luna` (Luna) and
`gpt-6.1-terra` (Terra).

“What does this parcel weigh in g, packaging included?” The lookup
returned `1.875`. With no unit on the field, Luna answered `1.875` and
Terra withheld an answer. With `Parcel weight including packaging (kg)`,
both gave `1875`. On a different task, Terra withheld two answers for an
opening of `1.28`. With meters specified, it correctly answered “no” to
“wider than 128 cm?” and “yes” to “at least 128 cm?”.

In the live comparison, each model saw the same 112 synthetic questions in
English, Japanese, Spanish and Chinese once per condition. Trials with and
without the unit were interleaved. Only the source unit in the public
output definition changed, affecting 104 questions. Eight were unchanged.
The agent used no calculator in either condition.

| Model | Passed without unit | Passed with unit | Gained | Lost | Total tokens before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Luna | 69/112 | 100/112 | 35 | 4 | 74,633 → 76,188 |
| Terra | 42/112 | 110/112 | 69 | 1 | 73,458 → 74,647 |

A pass required the expected answer or a correct decision to withhold it,
and compliance with the lookup restrictions. For example, on
`confirm-zh-14-1` Terra withheld the answer both times, but made a
prohibited lookup only without the unit. Removing that lookup counted
as a gain.

**Removing a unit did not change the answer key.** Without the unit,
guessing could score a pass and a justified refusal could fail. The study
also scored whether a response fit the evidence actually shown. On Terra
that score changed from **96 to 110** of 112, a much smaller change than
42 to 110. On Luna it changed from 33 to 100.

| Model | Answers matching the key | Correct decisions to withhold | Unsupported claims | Prohibited lookups |
| --- | ---: | ---: | ---: | ---: |
| Luna | 45 → 77 | 24 → 23 | 76 → 8 | 2 → 3 |
| Terra | 11 → 79 | 31 → 31 | 15 → 1 | 1 → 1 |

Both kinds of correct decision use the original key. Unsupported claims refer to
the evidence shown. These columns can overlap. The extra prohibited lookup
on Luna matters even with a higher score. The trials used synthetic tools.

A separate run repeated each question three times per condition. Passes
went from 206 to 303 of 336 on Luna (105 gains, 8 losses) and 129 to
334 on Terra (205 gains, 0 losses). Prohibited lookups changed from
7 to 9 on Luna and 1 to 0 on Terra. Keep these runs separate. Repeated
questions and translations are related observations.

The [live counts](measurement-live.csv) are an export of the recorded
confirmation results. `ok` counts passes against the original key and
`grounded` counts decisions consistent with the evidence shown. Gains
and losses compare the same question and repetition to the first condition
in each run. Input, output and total tokens cover all model calls. The
full request and response logs are unavailable here, so the live trials
cannot be rescored from this export. See also the separate
[English field-description controls](mcp/README.md#isolated-english-controls).

## What a calculation changed

In the [cord experiment](https://github.com/rdlabo-dev/agent-inside/blob/c954692505eb731c9d1b2dae923893bc0d00afa9/experiments/msp/README.md#L18-L51),
a customer wanted a continuous 120 cm piece. After five lookups the final
request no longer included the tool definitions. Repeating the field
description told the model that the stock was in millimeters. It still
selected one extra roll on both attempts. Adding `120 cm = 1200 mm` fixed
both. The equation supplied no product IDs.

On 16 fresh questions run twice, adding the conversion to the original
field text changed 27 correct answers to 30 out of 32. All three gains
came from two questions. Total tokens rose from 15,502 to 15,664. On
a separate repeat of 12 older questions, the result went from 15 to 17
out of 24, with **five gains and three regressions**. See the
[archived replay instructions](https://github.com/rdlabo-dev/agent-inside/blob/c954692505eb731c9d1b2dae923893bc0d00afa9/experiments/msp/REPRODUCE.md).

There was no consistent advantage to adding more text. With the source
units already present, a separate comparison reused the 336 trials per
model above as its baseline. It measured earlier strategies for adding
information after a read.

| Added to the result | Luna successes | Luna total tokens | Terra successes | Terra total tokens |
| --- | ---: | ---: | ---: | ---: |
| Nothing | 303 | 227,811 | 334 | 220,666 |
| Unit symbol again | 295 | 230,630 | 334 | 223,726 |
| Field descriptions again | 317 | 237,482 | 335 | 228,671 |
| Conversions, restoring descriptions if missing | 303 | 237,133 | 336 | 224,752 |
| Field descriptions and conversions | 322 | 241,521 | 336 | 232,757 |

On Luna the conversion with conditional restoration gained 14 trials
and lost 14. Adding conversions to repeated descriptions improved the
overall score but increased unsupported answers from 10 to 13. These
prototypes motivated testing a narrower calculation. None of these rows
measures a released plugin or isolates the effect of a Boolean length
comparison. See also [rejected approaches](rejected.md#parsing-and-units).

## What the packages actually added

The test used the [SDK](https://github.com/rdlabo-dev/agent-inside/tree/d53ddac28f6180b9c84cca89e8d299ce9f73be0e),
[unit conversion](https://github.com/rdlabo-dev/agent-inside/tree/e03301a01f8e076e819e9ac769c6bee1b53d927d/plugins/calculators/unit-conversion)
and [length comparison](https://github.com/rdlabo-dev/agent-inside/tree/7267ce8dd63369846e6a11e414e0ca783d9315bd/plugins/calculators/length-facts)
from the linked revisions. After 64 development cases, we checked 128
separately prepared questions. Each language had 16 requests for a fact
and 16 controls per package. The controls called for no calculation.

| Calculator | English facts supplied | Japanese facts supplied | Missed | Unwanted on controls | Extra bytes when supplied |
| --- | ---: | ---: | ---: | ---: | ---: |
| Unit conversion | 1/16 | 2/16 | 29/32 | 0/32 | 150–157 |
| Length comparison | 4/16 | 6/16 | 22/32 | 0/32 | 151–172 |

All 13 additions matched their intended field and exact fact. Zero
observed mistakes in so few additions gives little assurance about other
wording. For example, the water reservoir in `en-27` converted successfully,
but the trim in `en-01` did not. The comparison worked for the bike basket
in `en-45` and missed the power cord in `en-33`.

### Audit the 128 cases

[Inspect the questions, public fields, expected calculations and observed results](measurement-cases.csv).
Each `measurements` entry pairs a public description with a number. Blank
expected fields mark controls. Blank observed fields mean no extra line.
The expected field and fact were used only for scoring.

1. Run the named read-only tool with no arguments. Return one record with
   the listed measurements, `productName` set to `Harbour` and `priceJPY`
   set to `3200`, described as `Unit price including tax (JPY)`. Include a
   private memo in the application record and omit it from the public schema.
2. Use a scripted model that requests that tool once, then replies `done`.
   Run without plugins, with the indicated calculator alone and with both
   calculators in each order. Check one lookup, two requests, the same
   saved reading and no private memo in any request or saved result.
3. Compare the `calculation` on the second request to the expected field,
   its description, plugin ID and exact fact. Check that removing the
   calculation restores the ordinary request. The independent and combined
   runs agreed in both SDKs. Each row counts once.

`added_prompt_bytes` measures the difference in the UTF-8 length of
`JSON.stringify(requests[1].prompt)` in TypeScript with both calculators
versus neither. The replay cannot measure provider tokens, latency or
live task success. To decide whether to [use a calculator](../../plugins/README.md),
compare final answers and cost on your own questions with the described
tool as the baseline.
