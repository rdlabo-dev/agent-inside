# Contributing

Follow [AGENTS.md](AGENTS.md). To use the SDK without building it, start with the [SDK documentation](docs/README.md).

## Build and check

The tested host is Linux x86-64 with Node 24, npm, jq, uv, CPython 3.12 and Rust 1.100.1. Install the development tools once.

```sh
rustup toolchain install 1.100.1 --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
export RUSTUP_TOOLCHAIN=1.100.1
cargo install cargo-arc --version 0.6.2 --locked --debug
cargo install wasm-bindgen-cli --version 0.2.105 --locked
npm run setup
npm test
```

`npm run setup` installs the workspace dependencies, prepares Python 3.12 in `.venv` and builds both SDKs against the shared Rust runtime. After editing sources, run `npm run build && npm test`. For browser changes, also run the [Playground checks](playground/README.md#local-development).

The checks pack the three npm packages, install the core tarball and Python wheel in a temporary project, and call the same functions before adding MCP. They then install the MCP and auth tarballs and the wheel extra, type-check the public declarations and run the SDK journeys there. Package installation can access npm and PyPI. The agent loads the extension on its first turn. TypeScript loads the newly compiled Wasm only when running a turn. Test model calls and official MCP clients run locally without an API key or listener.

The [TypeScript](test/tools.ts) and [Python](test/tools.py) fixtures expose available times and the total price. The private note must stay out of the result. The [TypeScript](test/providers.mjs) and [Python](test/providers.py) transport tests exercise provider requests locally.

The tests exercise legacy and 2026-07-28 Streamable HTTP clients, including private read revocation, bad inputs, array output and object output. The MCP change tests also cover host approval, rejection, changed terms, revoked access and lost replies. They do not implement a complete authorization server or certify every protocol feature.

To write a local plugin, try the [TypeScript](docs/typescript/agent.md#adjust-the-next-model-request) or [Python](docs/python/agent.md#adjust-the-next-model-request) example. [Building an official calculator](plugins/calculators/README.md#add-a-calculator) covers the shared Rust code, bindings and installation tests.

### Measure local overhead

After `npm run setup`, run `npm ci --prefix playground`, `npm run build --prefix playground`
and `node playground/measure.mjs` on Linux or macOS. Pass a previous
`dist/measurements.json` as the last argument to compare runs. Verify shows a base
column when the exact main commit has cached measurements. Results are informational.

Each entry uses a separate minified ES2022 build. Initial bytes count statically
imported chunks once. Emitted bytes include all output chunks. Both use gzip
per file. MCP and auth target Node, the others target browsers. Package, Wasm
and linked Playground asset sizes are reported as file bytes.

Timings are medians across seven fresh processes with a fixed offline response.
First includes agent creation and one turn after import. Warm averages 500
turns after 100 warmups. Node streams the same 16 KiB through a fresh memory
store and drains the events after the result. Compare on equivalent hosts.
Use τ-bench separately for model latency, task quality and cost.

### Approval and recovery

[test/journey.py](test/journey.py) starts a fresh process for each request. It counts service attempts separately from commits, forces process exits before and after the durable claim and service write, and checks conversation continuity after recovery. The lost reply and updated quote scenarios also switch languages for the decision and return to the original binding for restoration.

## Scripted regressions

After setup, install Promptfoo separately. These checks assert the exact answer and actual lookup sequence. A missing color must cause no lookup. An unsupported color must fail validation before the model retries with red. A schema that permits both red and blue cannot catch a valid but unintended choice. Synthetic token counts check accounting only.

```sh
npm install --prefix dist/promptfoo --ignore-scripts --no-audit --no-fund promptfoo@0.128.0
PATH="$PWD/dist/promptfoo/node_modules/.bin:$PATH" npm run eval:promptfoo
```

[test/cases.json](test/cases.json) supplies the same scripted provider steps and expected service calls to both bindings. This measures control flow and forbidden dispatches. Live model accuracy, billed tokens and latency remain unmeasured.

[test/api.json](test/api.json) defines shared SDK calls and expected outcomes. Use `run` for questions, `decision` for agent decisions, `propose` for direct calls and `direct` for direct decisions. Supply options in TypeScript spelling. The Python harness translates known keys. `$offer` refers to a real offer in direct decisions and an unknown ID in agent decisions. A validation failure or thread conflict must not call the model, save data, preview or execute an action. Keep language-specific cases such as getters or positional arguments in the SDK tests.

### Application journeys

Run `node test/app-journeys.mjs` after building. These in-memory fixtures cover a booking quote followed by a changed decision, an order on a selected item, and an editable draft with and without screen data. They exercise the SDK without touching a production app or database. The stores only support sequential tests. Use the [host guarantees](docs/typescript/approval.md#save-changes-in-a-booking-service) in a real application.

The conditional order checks two vintages of the same wine. An unmet stock threshold or an ambiguous vintage must produce no proposal or write. When the condition holds, only the requested vintage and quantity may be proposed. The test approves that proposal and checks the saved order.

When no order is placed, the journey checks the structured reply used to choose an app message. It must explain sufficient stock with the requested vintage and actual count or ask which vintage the user means. Reporting an order in either case fails the test. This checks the message choice and facts. It does not grade free-form wording.

For an optional paid pass, run `node test/app-journeys.mjs --live ./model.mjs` with a trusted module exporting a default model and a spending limit enforced by your provider or adapter. This sends synthetic Japanese requests to the model. The same assertions check the approved quantity, saved record, stale decisions and cross-store isolation. The offline suite uses scripted responses and measures no model accuracy.

For external evaluation, follow the [τ-bench setup](benchmark/README.md).

## SDK guides

Edit the quick start and the five feature guides in [docs/typescript](docs/typescript). Run `npm run guides` to regenerate [docs/python](docs/python) and commit the results. Edit each migration guide separately.

- Give language-specific code fences a stable `id=`, for example `diff id=agent-progress`. Provide the Python version with the same ID in [scripts/python-guides](scripts/python-guides). Use `reuse` in [names.json](scripts/python-guides/names.json) for identical examples. Unmarked SQL, JSON and shell blocks are shared.
- Map inline API names in `terms` and shared terminology or links in `words`. Keep sentences out of the dictionary.
- For a language-specific paragraph, list or table, put `<!-- text=agent-timeout -->` on its own line immediately above the block in both guides' sources. Use a unique, stable ID. A blank line ends the block. Write relative links from the Python source file. The generator adjusts links into `docs` for the output page.
- For an unsupported feature, add its ID to `exclude` and put `<!-- feature=ID -->` after its heading and in any corresponding table row. See [storage](docs/typescript/storage.md).

## API reference

Document public TypeScript exports and overloads with JSDoc and Python APIs with docstrings.
The build generates the [TypeScript](docs/reference/typescript.md) and [Python](docs/reference/python.md)
references automatically. Run `npm run prebuild` to refresh the guides and references after setup.
Commit the generated files with the source change. CI checks for drift after the build.

## Check the developer experience

For an SDK or guide change, start at the README in a clean project. Follow the same task in TypeScript and Python. Record any missing imports, app functions mistaken for SDK calls, extra setup and steps that require a second guide. Compare with the previous release. The installed-package checks run and type-check the lookup examples in the README and both language guides.

For approval changes, try closing the dialog, rejecting, then approving a revised price in separate runs. Verify the booking stays unchanged until the guest approves the displayed terms. Restore the saved thread after a lost reply and check the write count. Use the [offline journeys](test/app-journeys.mjs) for repeatable checks.

## Review every pull request

Explain what users and developers can do before and after, including extra configuration, dependencies, persisted data, calls and tokens. Test the expected result and forbidden effects. Report the difference between scripted evidence and live measurements.

## Module boundaries

Keep portable turn and approval policy in [Rust](runtime/BOUNDARIES.md). Put I/O and language-specific validation in the bindings. Use the shared cases plus real installed consumers. The application owns identity, scoped storage, transaction isolation and receipts.

## Check code style

Use named functions for reusable operations. Keep public types inferred from definitions and adapter details local. Run `npm run format` to apply Prettier and ESLint layout fixes. Keep one blank line between consecutive SDK function declarations (including overloads), type aliases and interfaces. Run `npm run lint` to check ESLint rules and TypeScript import boundaries. Use `.venv/bin/ruff format` for Python and `cargo fmt --manifest-path runtime/Cargo.toml` for Rust.

Keep type declarations separate from implementations. Keep dependencies acyclic even when deriving types from functions.

- TypeScript SDK — Put aliases and interfaces in `types.ts`. Use only type declarations, `import type` and `export type` there. ESLint exempts `*.spec.ts` and `*.d.ts` from the placement rule.
- Python SDK — Put explicit type aliases, dataclasses, `TypedDict`, `NamedTuple` and `Protocol` in `_types.py`. Use `...` for protocol method signatures. Keep behavioral classes and functions in implementation modules. Run `.venv/bin/python sdk/python/check_types.py`.
- Rust runtime — Put structs, enums, unions, type aliases and trait declarations in `types.rs`. Keep functions and `impl` blocks in implementation modules. Run `cargo test --manifest-path runtime/Cargo.toml --test type_layout`.

`npm test` runs the same two stages as CI. `npm run test:source` checks formatting, lint rules and dependency cycles in all three languages and runs the Rust tests. `npm run test:packages` tests the installed packages. CI builds both SDKs once, then runs source and native checks, installed package tests, Playground, NestJS, Promptfoo and τ-bench in parallel. Recovery scenarios use independent databases and up to four workers. Each request still starts a fresh process. TypeScript checks include type-only imports. Core must not depend on the MCP or auth adapters.

Python wheel checks run on Linux x64 and Arm64, macOS Arm64 and Windows x64 for changes to the runtime, Python SDK, related tests or packaging workflows. The [wheel workflow](.github/workflows/wheels.yml) uses the same runners to test installs from PyPI after publication. Preserve the manylinux 2.17 and macOS 11 deployment targets when updating runners.

Keep the [original consumers](test/compat/consumer.ts) in [both languages](test/compat/consumer.py) and their five synthetic thread snapshots pinned to commit `67ae76f6` (after the conflict exception migration). The installed-package checks compile and run these callers against the new npm package and wheel. The rows were saved by that TypeScript SDK with a fixed clock, including the claim before commit. Python translates only the storage field names. Never regenerate these inputs during CI. Change the baseline only with an explicit migration decision and document what callers must change.

See the [1.x compatibility policy](docs/compatibility.md) when changing a public type, import path, saved thread or wire response.

### Freeze compatibility evidence

The [cross-language replay](test/compat/replay.py) uses synthetic Python
rows from commit `3d823c4c`. Both SDKs load the same rejected and
not-executed receipts, expired proposal and uncertain immediate write.
The clients exchange responses for [fixed requests](test/compat/replay.json)
without starting a network listener. Keep these pre-1.0 cases alongside
the original consumers.

Before tagging, run the installed-package suite against the reviewed
[API references](test/api.md). Exercise a fresh proposal, rejection,
execution claim and receipt with synthetic data in both languages. Check
that recovery preserves the operation ID and never repeats a write.
Resolve differences before the tag starts verification and publication.

After each stable publication, verify the package digests against the release
build. [Record the API from the exact tag](test/api.md#record-a-stable-release).
Check the proposed baseline and consumers against the verified npm archives
and wheel in a separate clean project. Submit the matching baseline in a
reviewed PR with the source tag and digests. For 1.0.0, also freeze versioned
consumer, storage and wire fixtures. Check the next development build against
these references before accepting further 1.x changes.

## Prepare a release

Review the diff since the latest stable tag. Write Markdown release notes for users covering new capabilities, fixes, breaking changes, migration steps and known limitations. Link relevant pull requests. Use relative guide links such as `[Python](docs/python/README.md)`. The command pins those links to the release tag and adds the comparison link. Keep the release history in [GitHub Releases](https://github.com/rdlabo-dev/agent-inside/releases).

Before releasing, run the [build and installed-package checks](#build-and-check) and verify the Playground. Check [npm](https://docs.npmjs.com/trusted-publishers/) for each package and [PyPI](https://docs.pypi.org/trusted-publishers/adding-a-publisher/) for `agent-inside`. The publisher must match `rdlabo-dev/agent-inside`, workflow `release.yml`, with environment `pypi` only for Python. Local checks cannot verify registry permissions.

From a clean main branch synchronized with origin, pipe the notes into `npm run release minor` on standard input. For example, with your Markdown in a shell variable, run `printf '%s\n' "$notes" | npm run release minor`. Choose `major`, `minor` or `patch` relative to the latest stable tag, or supply an explicit `X.Y.Z`.

For a release candidate, use an explicit version such as `npm run release 1.0.0-rc.1` with the same notes on stdin. Use a positive candidate number with no leading zeros. The Git tag is `v1.0.0-rc.1`. npm uses `next`, Python uses `1.0.0rc1`, and GitHub marks the release as a prerelease. Retry using the exact candidate version with `-- --retry`. To publish the stable version, explicitly request `1.0.0` and supply the final notes. The stable publication updates npm `latest`.

To patch the stable line during a candidate cycle, first return main to reviewed stable sources and package versions with the fix applied. Run the checks again and request the exact patch version. The command refuses to label a newer candidate as an older patch. The latest stable tag remains eligible for `--retry` while a candidate is current.

The command rejects empty notes before changing files. It updates package versions, the MCP dependency and lockfiles, commits the changes, and pushes main and the annotated tag together. The tag carries the notes used by the publication workflow.

Pushing `vX.Y.Z` starts [publication](.github/workflows/release.yml). It builds four wheels and three npm archives, publishes to npm then PyPI, tests public installs and creates the GitHub release. If publication stops after the tag push, check the published digests and fix the cause. From clean, synchronized main, run `npm run release X.Y.Z -- --retry` with the latest stable version or the current candidate version. This reruns failed jobs and their dependents in the original tag push run. GitHub uses the workflow and release notes from that tag, even if main has advanced. A missing, active or successful run cannot be retried. The workflow rejects conflicting files.
