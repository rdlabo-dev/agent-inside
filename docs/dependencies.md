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
