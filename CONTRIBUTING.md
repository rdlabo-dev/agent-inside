# Contributing

Follow [AGENTS.md](AGENTS.md) and the [build guide](BUILD.md). Run `./setup.sh` once and `./build.sh && ./check.sh` after changes. For browser changes also run the Playground checks in the build guide.

## Review every pull request

Explain what users and developers can do before and after, including extra configuration, dependencies, persisted data, calls and tokens. Test the expected result and forbidden effects. Report the difference between scripted evidence and live measurements.

## Module boundaries

Keep portable turn and approval policy in [Rust](runtime/BOUNDARIES.md). Put I/O and language-specific validation in the bindings. Use the shared cases plus real installed consumers. The application owns identity, scoped storage, transaction isolation and receipts.

## Check code style

Use named functions for reusable operations. Keep public types inferred from definitions and adapter details local. Run `npm run format` to apply Prettier and `npm run lint` to check ESLint rules and TypeScript import boundaries. Use `.venv/bin/ruff format` for Python and `cargo fmt --manifest-path runtime/Cargo.toml` for Rust.

In TypeScript SDK source, put type aliases and interfaces in `types.ts`. Use only type declarations, `import type` and `export type` there. Keep dependencies acyclic even when deriving types from functions. ESLint exempts `*.spec.ts` and `*.d.ts` from the placement rule.

Both local development and CI use `./check.sh`. It checks formatting, lint rules and dependency cycles in all three languages before testing the installed packages. TypeScript checks include type-only imports. Core must not depend on the MCP or auth adapters.

## Playground development

Run `./setup.sh` from the root, then `cd playground && npm ci && npm test && npm start`. Use `npm run chatgpt` only when testing the local sign-in path. Use mock data for standard tests.
