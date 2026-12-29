# Which decisions can a local interpretation improve?

[Stopped-run results, counterexamples and resume instructions](handoff.md)

These experiments isolate a decision made after a synthetic service has
disclosed its answer. The service, question, semantic annotation and answer
key are separate. No production parser, credentials, SDK behavior or public
API ships with the fixtures. See [G1 findings and counterexamples](g1-results.md). The [protocol](protocol.md) defines the design
and thresholds. Read the [score definitions](stats.md) before comparing arms.

## Run offline

Use Node 24 with the [repository dependencies and built SDK](../../../../CONTRIBUTING.md#build-and-check).
Run from this directory.

```sh
node study.mjs plan
node --test *.test.mjs ../scope/*.test.mjs ../../tests/labels.mjs ../../tests/oracle.mjs
node ../scope/probe.mjs export > prompts.jsonl
node --expose-gc q-walk.mjs
node noise-types.mjs | diff - noise-types.csv
```

- [Q](q.md) measures questions asked of a private simulator. Compare
  candidate entropy to answer entropy on Q3/Q4, then planning and local wording.
- [R](r.md) distinguishes public labels from requested values and counts
  wrong references on lists of 3 to 100 records.
- [N](n.md) separates serialization, resolving references, projection and
  computation. Continued schema costs have a separate denominator.
- [P](p.md) checks the event independently of its explanation and blocks
  follow-ups that would rely on a disproved premise.
- [G1](g1.mjs) uses the frozen [probe](../scope/probe.mjs). The original
  export is compared byte for byte in [tests](g1.test.mjs). The localized
  panel changes instructions and rephrases the negative question as a
  declarative statement. The two changes are confounded on that task.
- [G2–G6](graph-forms.md) vary the rendering of [the same observations](graph-data.md).
  G7 runs alias triples, direct triples and direct sentences in the [real SDK](sdk.md).
  This comparison was fixed in advance to separate alias resolution from wording.
- [Noise](noise.md) tests incorrect interpretations and fallback offline.

## Run with Login with ChatGPT

These commands consume plan usage. Use an empty output directory for a new
run. For a restart use the same directory and same checkout. Each command
runs at most six requests concurrently. Run one command at a time. Inspect
the pilot before proceeding. The default launcher uses the repository's
benchmark login. An existing local session can instead supply the absolute
path to its benchmark module exporting `connectSession` via `CHATGPT_SESSION`.
No credential is passed as a command argument. Set `ORACLE_SDK` only for
a separate build of the same SDK source.

```sh
mkdir -p results
node g1.mjs smoke results
node g1.mjs original results
node ../scope/probe.mjs score results/original.jsonl
node g1.mjs localized results
node study.mjs smoke results
node study.mjs dev results
node study.mjs report results
node study.mjs confirm results
node study.mjs terra results
node study.mjs report results
node noise.mjs results/original.jsonl > noise-g1.csv
```

The pilot is the first six original G1 inputs and the first matched block
in each of nine panels (82 development trials). Stable hash ordering
interleaves arms within each case and repetition. The two confirmation
panels use the same held-out questions with different models. Estimate
development effects before inspecting confirmation. Keep controls even
when development was unfavorable. Only the predeclared candidates can
qualify for adoption.

A journal line records one completed attempt, including SDK failures.
Every transport interruption goes to the adjacent `.errors` file. A
retry within an attempt costs wall time and is recorded separately.
A restart skips completed IDs. Usage on rejected HTTP calls is unknown.
Do not add derived contrasts to trial totals. In particular the original
and localized axis panels reuse paired observations. Each G1 row contributes
to one raw arm and up to three matched axis contrasts. Five operators
define the bootstrap clusters, so uncertainty estimates are coarse.

## Falsification

The [additional live controls](challenges.md) compare order changes to
independent generations of identical requests, exchange answer symbols
and cross question wording with instructions. Run
`node challenges.mjs live results` after G1, then rerun the report.
The four separate offline panels challenge [question order](q-counter.md),
[display collisions](r-counter.md), [text and calculation](n-counter.md)
and [incomplete event evidence](p-counter.md). The original screens remain
frozen even when an adversarial input breaks a rule.
