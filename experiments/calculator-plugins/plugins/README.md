# Add a calculator

1. Add a directory here named `name@1`. Use lowercase ASCII letters, digits
   and hyphens for the name and a positive integer for the version. Only
   include reviewed code. The [build script](../build.rs) sorts the
   directory names and compiles each `mod.rs` into one fixed registry.
2. Implement `pub(crate) fn matches_field(question: &str, field: &str, description: &str) -> bool`
   and `pub(crate) fn calculate(input: &Measurement<'_>) -> Option<Vec<String>>`.
   See the [type](../src/types.rs) and [test example](../tests/zero-probe@1/mod.rs).
   Match the requested quantity from the public description before seeing
   any values. Keep a competing field in the requested unit eligible even
   if it needs no arithmetic. Use the same check in direct calls to
   `calculate`. Return one nonempty fact per value in call and row order,
   or `None` for the entire column.
   Leave permissions, eligibility, approvals and operations to the host.
3. Add [cases.json](../tests/zero-probe@1/cases.json) with at least one success
   and one skip, using unique case IDs across the package. Each row contains
   the case ID, question, field, public description, JSON number tokens and
   expected result. Use `null` for a skip or an array of the plugin ID followed
   by the expected fact strings. Use the token `"null"` for an unavailable
   reading. Include a change of subject or scope that should cause a skip.
   For competing columns, add [choices.json](../tests/zero-probe@1/choices.json).
   Each case gives the question, a record of public description and value
   pairs, and either the expected field and fact or `null` for no disclosure.
   The installed SDK tests make the additional fields nullable.
4. Add `plugin.mjs`, `plugin.d.ts` and `plugin.py` beside `mod.rs`. Follow the
   [test factory](../tests/zero-probe@1/). A directory `zero-probe@1` exports
   `zeroProbe()` and `zero_probe()`. Choose a name that yields a unique
   factory in each language. For example, `a1@1` and `a-1@1` both export
   `a1()` in JavaScript and cannot ship together. Return `calculator` with
   the same ID as the directory.
   Keep options local to the factory. Validate and copy them at construction.
   A dimension filter runs at both selection and calculation. In-process
   code must still be trusted with the question and field metadata.
5. Run the [shared checks](../README.md#run-the-experiment). Add an example
   for each binding. The runner executes optional `test.mjs` and `test.py`
   scripts against the installed archives, with `dist/panel.json` available
   in the consumer's working directory.

The [decimal parser](../../../runtime/src/decimal.rs) works from the serialized public
number. It normalizes exponents and negative zero, and declines negatives,
values over 9,007,199,254,740,991 or decimal expansions over 38 characters.
It cannot recover precision lost before serialization. The [unit helpers](../src/unit.rs)
support exact, dimension-preserving conversions. They cannot decide which
quantity the user meant.

The SDKs, adapters and build script need no plugin-specific branches.
A change to the available plugins requires a new build. Loading external
code at runtime is outside this experiment.
