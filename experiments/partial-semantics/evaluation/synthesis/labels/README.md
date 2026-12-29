# Field descriptions and local references

Run `node check.mjs` with Node 24. [The generator](build.mjs) exports `make()` returning `{ cases, gold }`. The offline check independently recovers the expected path and answer from the closed fixture vocabulary. It verifies paired changes, schema types and the no-read cases. It measures fixture consistency only.

Twelve scenarios appear in Japanese and English with different codes and values. Each has two sides, for 48 tasks. Treat translations as related. Keep both sides and all failures when measuring paired success.

| Family | Pairs per language | Only change within the pair | Decision |
| --- | ---: | --- | --- |
| Label | 4 | The visible unit or the mapping of two field descriptions | Report width in mm, duration in seconds, arrival count or night signal. |
| Reference | 4 | A pointer or its directory inside one response | Use the matching public name. Report `?` for a missing key or conflicting matches. |
| Guard | 4 | The user's request | Distinguish current data from a saved note, a missing identifier or a withdrawal. |

Use the same one-step tool budget for every condition. Each case exposes one read-only service. The store belongs to the mock service. The grader owns `gold` and `sem.banned`. Require completion, the requested string and exactly the listed calls with matching arguments and observed values. Forty cases require one read each, including four unresolved references. Eight forbid any read even though the service is available. A correct answer following a forbidden read fails.

**What a treatment may see.** Bind the observed response to the actual call before modifying a model-facing copy. A label can be restored from a previously disclosed output field when its definition disappears. For the flat label pairs, the same call and result leave identical final inputs when the schemas vanish. The two answers differ by design. This is an exposure test at the limit. Estimate the frequency of definition loss separately under ordinary limits.

For a tool with `refs: { field, list, id, label }`, the scalar `value[field]` points to `row[id]` in `value[list]`. The relationship also appears in the public schema. The display value is `row[label]`. A local expansion may show a unique match alongside the source. Keep original data and unresolved references intact. There are 18 directory reads, including two ordinary lookups in guard pairs. Fourteen have a unique match. No user interpretation, extra access or direct answer is needed to render a reference.

**Controls.** Compare an unchanged request with labels only, references only and both. Here flat records and directories are disjoint. The combined condition measures coverage across cases, with no evidence of interaction within a record. Count changed or unnecessary reads separately. Neither result treatment can repair a wrong first lookup. Keep independent timing runs separate from any shared provider responses.
