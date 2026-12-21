# Contributing

Follow [AGENTS.md](AGENTS.md) and the [build guide](BUILD.md). Run `./setup.sh` once and `./build.sh && ./check.sh` after changes. For browser changes also run the Playground checks in the build guide.

## Review every pull request

Explain what users and developers can do before and after, including extra configuration, dependencies, persisted data, calls and tokens. Test the expected result and forbidden effects. Report the difference between scripted evidence and live measurements.

## Module boundaries

Keep portable turn and approval policy in [Rust](runtime/BOUNDARIES.md). Put I/O and language-specific validation in the bindings. Use the shared cases plus real installed consumers. The application owns identity, scoped storage, transaction isolation and receipts.

## Check code style

Use named functions for reusable operations. Keep public types inferred from definitions and adapter details local. Check Rust with `cargo fmt --manifest-path runtime/Cargo.toml --check`. Use Ruff on the Python files you edit. TypeScript declarations are checked from the installed tarballs.

## Playground development

Run `./setup.sh` from the root, then `cd playground && npm ci && npm test && npm start`. Use `npm run chatgpt` only when testing the local sign-in path. Use mock data for standard tests.
