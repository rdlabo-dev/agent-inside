# Checking published SDK contracts

`npm run test:packages` checks the installed npm packages and wheel. Keep the
[earlier consumers](compat) unchanged. The API checks complement those callers
with TypeScript assignability checks and Python signature checks, including
overloads, keyword names, defaults and unpacked options. The checks exercise
both compatible and breaking examples on every run.

The TypeScript compiler checks the old public imports against the new runtime
exports, call signatures and type declarations. It tries the minimum and maximum
generic arities. Keep real consumer examples for inference, conditional types
and behavioral defaults. Python compares normalized annotations conservatively.
Review a flagged change in context, especially a renamed internal type.
Structural assignability can miss a removed optional field. A Python alias
can also keep its name while the fields of a union member change. Keep
examples that construct and narrow each stream event in the
[TypeScript](public.ts) and [Python](public.py) consumers, including progress
with and without a description. Neither check proves semantic compatibility.

## Current reference

The [candidate](api/candidate.json) records the 0.7.1 development build
of the three npm packages and the Python wheel from SDK sources at
`d1f1b1dcebf8e1a37acbc5bad6445d7b6bf8106f`. The version in the manifests
has not advanced since the previous release. Use the commit to reproduce
this local build. The [release checklist](../CONTRIBUTING.md#freeze-compatibility-evidence)
covers verification against published artifacts before freezing 1.0.0.

## Recording a baseline

Use a clean worktree at the reviewed commit and run `npm run setup`.
Recording is manual, runs the package checks first and refuses to overwrite
an existing file. CI only reads the committed baselines.

1. During 0.x, `{"phase":"bootstrap"}` exercises the comparison against the same
   build. It makes no claim about stable compatibility and cannot pass on 1.x.
2. Run `npm run test:packages -- --record-api candidate` for the reviewed
   pre-release. Set [baseline.json](api/baseline.json) to `{"phase":"candidate"}`
   to compare subsequent builds through 1.0.0 with [the candidate](api).
3. After verifying the stable artifacts, run
   `npm run test:packages -- --record-api 1.0.0` on the exact 1.0.0 release
   commit. Set `{"phase":"stable","latest":"1.0.0"}`. Repeat with the actual
   version for each new stable 1.x release. The check uses 1.0.0 and the
   latest recorded stable release, once each. A missing baseline fails CI.

Review the new JSON alongside the manifest, run `npm test` and submit both
together. Keep 1.0.0 fixed. Resolve a breaking change in the SDK before
advancing the manifest.
