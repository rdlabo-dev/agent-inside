# Calculator plugins for read-only tools

A customer asks for the weight of a parcel in grams. Your shipping tool
returns `1.875`. Is the model missing a unit, or did it get the conversion
wrong? **Try the tool alone first.**

In a [live test](../benchmark/partial-semantics/measurements.md#describe-the-reading-first),
one model answered `1.875` and another withheld the answer. Changing the
field description to `Parcel weight including packaging (kg)` was enough
for both to answer **1,875 g**. No plugin ran.

## Decide what to change

| What you see | What to try |
| --- | --- |
| The lookup returns the wrong record or value. | Fix the lookup and check access in the app. |
| A number has a fixed meaning, but the model lacks the unit, scope or tax basis. | Describe it once in the public output schema. See [TypeScript](../docs/typescript/tools.md#describe-ambiguous-output-fields) or [Python](../docs/python/tools.md#describe-ambiguous-output-fields). |
| The unit varies by row, or the answer must always include it. | Return the unit with each value. A [request limit](../docs/reference/context.md#limits) can hide the schema. |
| The app already applies a rounding policy or determines whether stock can be sold. | Return the authorized result of that calculation from the tool. |
| The model sees the right measurement but still gets the math wrong. | Try a calculator on that agent. Test a question it should handle and one it must leave alone. |

A calculator runs locally after an authorized lookup. It can add a fact
to the next model request. The model still sees the original result and
writes the final answer. The calculation adds no model call. It can add
input tokens. The SDK keeps the original tool result in storage and leaves
MCP responses unchanged.

| A tool already reports… | The user asks… | A calculator can add… |
| --- | --- | --- |
| Shipment mass of 1,250 g | What is the shipment mass in kilograms? | `1.25kg` from [unit conversion](https://github.com/rdlabo-dev/agent-inside/pull/625) |
| Usable rope length of 120 cm | Is the usable length of the rope over 120 cm? | `usable(cm)>120: false` from [length comparison](https://github.com/rdlabo-dev/agent-inside/pull/626) |

These experimental packages recognize limited phrasing. In a
[scripted check](../benchmark/partial-semantics/measurements.md#what-the-packages-actually-added)
they supplied 3 of 32 requested conversions and 10 of 32 requested length
checks. A skipped calculation leaves the model to answer as usual. Test
the final answers in your own app before keeping either package.

## Use a calculator on one agent

Pass a trusted object in `plugins` when creating the agent. Keep the model,
tools and authorization as they are. Installing a package alone changes
nothing. Omit `plugins` to compare or disable it.

Use a **read-only turn**. Offering an action disables the calculation even
if the model never calls it. Files, screen context and typed replies also
disable it. If the extra fact would exceed the request size limit, the SDK
can drop it after the calculator has run.

The [TypeScript](../docs/typescript/agent.md#add-a-calculated-fact-after-a-lookup)
and [Python](../docs/python/agent.md#add-a-calculated-fact-after-a-lookup)
guides define a booking lookup and a local `guestPairs` or `GuestPairs`
calculator. With those objects, the only change is at agent creation.

```diff
- const agent = createAgent({ model, tools: { getBooking } })
+ const agent = createAgent({ model, tools: { getBooking }, plugins: [guestPairs] })
```

```diff
- agent = Agent(model, tools=[get_booking])
+ agent = Agent(model, tools=[get_booking], plugins=[GuestPairs()])
```

“Can every guest on booking B42 sit in a pair?” can now add `all paired`
for two guests. “What is the total for booking B42?” should leave the
request unchanged. A package factory returns the same kind of object.
See the [available calculator directories](calculators/) to try one.

## Write a calculator for your app

The booking example above uses only the public SDK. You can define the
calculator in your app or distribute it in a package. You do not need to
build Rust or register anything here.

- Give the object a unique stable ID such as `guest-pairs`. The SDK rejects
  duplicates when creating the agent. Your package manager handles versions.
- Match the question, field name and public description before seeing values.
  A match across two columns is ambiguous. No calculator gets either column.
- For the selected column, return a fact for every reading, in order, or
  decline the entire batch. A failed callback contributes nothing. If two
  calculators produce complete answers, neither wins by registration order.
- Use trusted code. The SDK checks access before each callback and inference.
  The callbacks run in your process and can see the question and public field
  metadata. Access revocation stops the turn. A callback cannot approve a write.

The [shared runtime](../runtime/src/read_facts.rs) uses fresh reads, including
new reads on a resumed conversation. It accepts records, lists of records
and a named list inside a record. Missing readings in a valid result,
ambiguous schemas and incomplete reads prevent a calculation. A later lookup
starts from the original readings.
A single complete answer adds a JSON line only to the model's copy.

```json
{"calculation":{"plugin":"unit-conversion","field":"mass","description":"Shipment mass (g)","fact":"1.25kg"}}
```

For a list, `facts` follows the row order. A named list also has an `array`
key. Saved records, approvals, other tool outputs and MCP responses stay intact.

## Install a local package

Use a checkout that contains the calculator you want in
`plugins/calculators/`. The SDK and packages here are experimental. A
registry release with the same version may predate this API. Follow the
[repository setup](../CONTRIBUTING.md#build-and-check) once. At the
repository root, run the assignment for the directory in your checkout.

| Calculator | Shell command |
| --- | --- |
| Convert measurements | `name=unit-conversion` |
| Compare lengths | `name=length-facts` |

Build the chosen package in that shell.

```sh
repo="$PWD"
npm run build:plugin -- "$name"
```

For **TypeScript**, pack the SDK at the repository root. In the same
shell, switch to your npm project and install the local files. The tool
examples use Zod 4.

```sh
npm pack ./sdk/typescript/core --pack-destination dist
cd /path/to/your/npm-project
npm install "$repo"/dist/agent-inside-core-*.tgz "$repo"/plugins/dist/packages/"$name"/*.tgz zod@4
```

For **Python**, activate your app's virtual environment in that shell.
The SDK wheel comes from `npm run setup`.

```sh
uv pip install "$repo"/dist/agent_inside-*.whl "$repo"/plugins/dist/packages/"$name"/*.whl
```

Use the archives for one matching build. If you have several builds in
`dist/`, replace the wildcards with the filenames for your version.
Each calculator has its own npm tarball and wheel. Install only what
your agent uses.

## Build and check

To verify all calculators present in this checkout, run this from the
repository root after [setup](../CONTRIBUTING.md#build-and-check).

```sh
npm run build:plugin
```

Look for `Verified` and the number of questions and competing columns. In
a checkout without official calculators this still tests the
[test calculator](test/zero-probe/). That sample never ships.

The SDK build and the release workflow remain separate. Both package
versions and the required SDK versions follow the checkout, including
the Python spelling of release candidates. A package's ID stays the same
across upgrades. Keep the lockfile, exact application configuration and
input data when reproducing a result.

A TypeScript package contains only its calculator's Wasm and bindings.
It instantiates Wasm on the first field check. A wheel loads its own
native extension on first use. You can install and remove each calculator
individually. Upgrade the SDK and the official calculators you use together
to the same version. Installing both calculators includes two copies of
the shared arithmetic.

The package check allows 38,000 bytes of optimized Wasm per official
calculator, leaving 24,000 bytes for SDK support in a 100,000-byte budget
for two calculators. This counts raw Wasm before npm compression. It
also checks the initial two pages of linear memory and storage reuse on
repeat calls. These checks apply to the packages built here. They impose
no limit on a calculator object defined in your app.

## Add a calculator

For an official calculator, start from [zero-probe](test/zero-probe/).
Create one directory under `calculators/`. Its name is the ID both factories
return. The [package check](scripts/check.py) derives the export names from
that directory and calls each factory without arguments. Supply defaults
for any options. These naming conventions apply to official packages only.
An app can pass a local calculator object directly.

| File | What belongs here |
| --- | --- |
| `runtime/mod.rs` | Select a field and calculate the complete batch in Rust. Keep declarations in `runtime/types.rs` when needed. |
| `sdk/typescript/index.ts` | Export a camelCase factory. For `mass-converter`, `massConverter()` must work without arguments. Put aliases and interfaces in `types.ts`. The compiler emits the declarations. |
| `sdk/python/__init__.py` | Export a snake_case factory. For `mass-converter`, `mass_converter()` must work without arguments. Put data and type declarations in `_types.py`. |
| `test/cases.json` | Shared positive and negative examples. Each row has a case ID, question, field, public description, serialized number tokens and expected answer. Use `null` for a skip or an array of the ID followed by one fact per token. |
| `test/choices.json` | Optional competing columns. Give a question, field-to-description-and-value pairs, and the expected field and fact or `null` for no disclosure. |
| `test/typescript.mts` and `test/python.py` | Exercise the same examples and factory options against the installed packages. |
| `README.md` | Show when a better tool is enough, what the calculator adds, supporting evidence, a working example and a case it misses. |

Keep recognition and arithmetic in the [Rust module](runtime/src/lib.rs).
Use the shared [decimal](../runtime/src/decimal.rs) and [unit](runtime/src/unit.rs)
helpers where appropriate. The Wasm target uses `no_std` with `alloc`.
Use `alloc` for strings and collections and `core` for library functions.
Keep the parser iterative so that the stack stays bounded. Use the SDK
bindings for language-specific validation and copy options at construction.
A filter must apply during field selection and calculation.

The [check](scripts/check.py) compares raw and optimized Wasm, exercises
the installed public APIs and checks the same results in both SDKs. It
covers single-field, record and list shapes, both registration orders,
revoked access and removal of an independently installed calculator.
`plugins/dist/installed-observations.json` records the official calculators
checked by the last successful run. It contains `{}` after a probe-only run.
The fixed model always returns `done`. The checks establish which
facts reach the model. They cannot measure live answer quality, token use
or latency.
