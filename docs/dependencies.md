# Dependency compatibility

The package manifests define the supported versions. The TypeScript SDK
pins the AI SDK provider interface and MCP server. Its optional OpenAI
peer accepts `^4.0.141`. Python pins Pydantic and the optional MCP SDK.

After `npm run setup`, run `npm run test:packages` for the versions used in
CI. Run `npm run test:packages -- --updates` to repeat the installed-package
suite with same-major upgrade candidates. The second command uses npm and
uv overrides in a temporary consumer and prints the resolved versions.
Both runs require registry access for installation. The tests use offline
model responses.

## Runtime coverage

Use Node.js 24 for the installed TypeScript package checks. The NestJS
example also runs on Node.js 26 with PostgreSQL. The example exercises
one integration on that runtime. It does not establish a Node.js minimum
or coverage for every browser or edge runtime.

Python requires CPython 3.12 or later for the published stable ABI wheels.
The [wheel workflow](../.github/workflows/wheels.yml) builds on 3.12,
checks 3.15 and verifies published installs on 3.14. Wheel targets are
Linux with glibc 2.17 or later (x86-64 and arm64), macOS 11 or later
(arm64) and Windows (x64). These are package targets. CI runs on specific
host images and does not test every OS or interpreter version.

## Local check on 2026-12-26

The candidate set passed the installed-package suite on macOS arm64 with
Node 24.17.0 and Python 3.12.16. This included type checks, 27 shared cases
and 50 API cases per language, MCP and cross-language thread recovery.

| Dependency | Baseline | Candidate |
| --- | --- | --- |
| AI SDK | 7.1.15 | 7.1.20 |
| AI SDK provider | 4.0.43 | 4.0.43 |
| OpenAI adapter | 4.0.141 | 4.0.144 |
| Google adapter | 4.0.146 | 4.0.149 |
| Anthropic adapter | 4.0.125 | 4.0.128 |
| MCP TypeScript client and server | 2.5.0 | 2.6.0 |
| MCP Python | 2.4.0 | 2.4.1 |
| Pydantic | 2.14.4 | 2.14.4 |

The probe checks one combined resolution. A passing run leaves published
requirements unchanged. Review each dependency change before updating a pin.
