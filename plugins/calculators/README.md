# Official calculators

Each directory provides a named export in `@agent-inside/plugins` and a
Python wheel. The build discovers these directories. The SDK only runs
the factories your app registers.

Start with the [tool and plugin examples](../README.md) to decide if a
calculator would help. Then [install the local package](../README.md#install-a-local-package)
and try the offline check in its README. For a plugin in a single language,
follow the [TypeScript](../../docs/typescript/agent.md#adjust-the-next-model-request)
or [Python](../../docs/python/agent.md#adjust-the-next-model-request) guide.

The [measurements](measurements/) plugin shares one Wasm module across
conversion and comparison. The package check caps that module at 50,000
bytes and other modules at 38,000 bytes each. All official modules together
must fit in 76,000 bytes, reserving 24,000 bytes of the 100,000-byte budget
for SDK support. This counts optimized Wasm before npm compression. It
also checks the initial two pages of linear memory and storage reuse on
repeat calls. These checks apply to the packages built here. They impose
no limit on a calculator object defined in your app.

## Add a calculator

To contribute a calculator shared by both SDKs, start from [zero-probe](../test/zero-probe/).
Create a directory under `plugins/calculators/`. Its name is the ID both factories
return. The [package check](../scripts/check.py) derives the export names from
that directory and calls each factory without arguments. Supply defaults
for any options. These naming conventions apply to official packages only.
An app can pass a local calculator object directly.

| File | What belongs here |
| --- | --- |
| `runtime/mod.rs` | Use `applicable` to skip irrelevant questions before reading data, `matches_field` to identify candidates and `calculate` to handle the entire batch. Put types in `runtime/types.rs`. |
| `sdk/typescript/index.ts` | Export a camelCase factory. For `mass-converter`, `massConverter()` must work without arguments. Put aliases and interfaces in `types.ts`. The compiler emits the declarations. |
| `sdk/python/__init__.py` | Export a snake_case factory. For `mass-converter`, `mass_converter()` must work without arguments. Put data and type declarations in `_types.py`. |
| `test/cases.json` | Shared positive and negative examples. Each row has a case ID, question, field, public description, serialized number tokens and expected answer. Use `null` for a skip or an array of the ID followed by one fact per token. |
| `test/choices.json` | Optional competing columns. Give a question, field-to-description-and-value pairs, and the expected field and fact or `null` to expect no note. |
| `test/typescript.mts` and `test/python.py` | Exercise the same examples and factory options against the installed packages. |
| `README.md` | Show when a better tool is enough, what the calculator adds, supporting evidence, a working example and a case it misses. |

The [shared calculator code](../runtime/src/lib.rs) lives with the plugins.
It [resolves schemas and columns](../runtime/src/fields.rs) for a record, a
list of records or a named list inside a record. It supports described
numeric fields. A missing reading or a second matching column prevents
that calculator from adding a note. Use the [decimal](../runtime/src/decimal.rs)
and [unit](../runtime/src/unit.rs) helpers where appropriate.

The Wasm target uses `no_std` with `alloc`.
Use `alloc` for strings and collections and `core` for library functions.
Keep the parser iterative so that the stack stays bounded. Use the SDK
bindings for language-specific validation and copy options at construction.
Check each filter with supported and excluded inputs in both SDKs.

The [check](../scripts/check.py) compares raw and optimized Wasm, exercises
the installed public APIs and checks the same results in both SDKs. It
covers single-field, record and list shapes, both registration orders,
revoked access, unused Wasm removal in browser bundles and uninstalling the test probe.
`plugins/dist/installed-observations.json` records the official calculators
checked by the last successful run. It contains `{}` after a probe-only run.
The fixed model always returns `done`. The checks establish which
facts reach the model. They cannot measure live answer quality, token use
or latency.
