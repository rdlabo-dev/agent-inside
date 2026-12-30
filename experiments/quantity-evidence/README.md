# What does a measurement prove?

A tool reports 240 cm. If the device caps readings at 240 cm, the underlying length could be 240 or 241 cm. It must be at least 2.4 m, but its exact length is unknown. If the device rounds first, even that lower bound may fail.

This offline Rust experiment checks a claim against **every value in every supplied alternative**. It returns `None` if the answer is uncertain. No SDK, model or tool calls use this code.

Run `cargo test --locked --offline` here with Rust 1.100.1. The tests include the example above. No external crates or credentials are needed.

| Evidence | Claim | Result |
| --- | --- | --- |
| Exactly 240 cm | Length in metres | `Some("2.4")` |
| At least 240 cm | At least 2.4 m | `Some(true)` |
| At least 240 cm | Greater than 2.4 m | `None` |
| From 230 to 250 cm | Different from 2.4 m | `None` |
| Exactly 1 second | Duration in minutes | `None` because the decimal repeats |

[The code](src/lib.rs) accepts nonnegative decimal strings and explicit, case-sensitive symbols for length, mass, volume, duration and energy. Bounds include their endpoints. Malformed decimals, incompatible units, unavailable alternatives and checked integer overflow all cause abstention. A known lower bound is different from a missing observation.

## Before using the result

The [examples](tests/claims.rs) supply the intended quantity, observation time, units, measurement rules and comparison. All alternatives must describe the same authorized fact. Preserve any unresolved alternative as `Unknown`. A schema maximum alone cannot establish that a device caps its readings.

The calculator cannot establish these premises or detect a missing interpretation. If the question names a different column, even an exact conversion can give the wrong answer. Keep the original request, history and observations available. No app declarations, prompts, permissions or SDK behavior change.

## After a tool returns

[Three offline oracle experiments](oracle/README.md) test choosing a calculation after a lookup, showing numeric order while keeping every row and explaining an unresolved comparison. They include rejected shortcuts, reproducible counterexamples and inputs for a later model comparison.

[Counterexamples and earlier experiments](https://github.com/rdlabo-dev/agent-inside/blob/158d6939e18e352a41f54e6b2a706a228f38c050/experiments/partial-semantics/evaluation/follow-up/README.md)
