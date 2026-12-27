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
A Python private class rename or a TypeScript tool symbol moved to a new
declaration file can flag unchanged public behavior. Recheck the original
consumer and a breaking example before adjusting the comparison. Preserve
the reviewed snapshots.
Structural assignability can miss a removed optional field. A Python alias
can also keep its name while the fields of a union member change. Keep
examples that construct and narrow each stream event in the
[TypeScript](public.ts) and [Python](public.py) consumers, including progress
with and without a description. Neither check proves semantic compatibility.

## References

[baseline.json](api/baseline.json) selects the last reviewed API. CI reads
the selected files and fails if one is missing or has the wrong release
version.

| `latest` | Files compared |
| --- | --- |
| `"candidate"` | [candidate.json](api/candidate.json) through the 1.0.0 build |
| `"1.0.0"` | `1.0.0.json` once |
| Later stable 1.x version | `1.0.0.json` and `latest.json` |

The candidate comes from the 0.7.1 development build at
`d1f1b1dcebf8e1a37acbc5bad6445d7b6bf8106f`. Reproduce it from that commit.
It stays fixed until the first stable baseline is verified.

For this pre-1.0 candidate only, `migrateCandidate` in [the contract check](api/check.mjs)
accounts for the deliberate removal of the two decision-only imports, Cloudflare's
decision helper and attached reviewer, the decision provider type, Python's decision
factory and reviewer parameter, and review events. It also replaces the
version-specific compression types with the opaque JSON object carried by
storage and removes thread storage from direct read options. Installed
consumers check the direct read signature and access saved lookup fields. All other candidate declarations remain subject to
the original checks. The frozen consumers, wire fixtures and
1.x baselines do not use this adjustment. See the migration notes for
[TypeScript](../docs/reference/typescript-models.md#migrate-from-model-review)
and [Python](../docs/reference/python-models.md#migrate-from-model-review).

## Record a stable release

1. In a clean worktree at the published tag, run `npm run setup` and
   `npm run test:packages -- --record-api 1.0.0`, substituting the exact
   stable version. This writes `dist/api-1.0.0.json` after the checks pass.
   Recording refuses CI, prereleases and existing output files.
2. [Verify the published artifacts](../CONTRIBUTING.md#freeze-compatibility-evidence).
   For 1.0.0, replace `test/api/candidate.json` with the verified file named
   `test/api/1.0.0.json` and remove the candidate selection code and its tests.
   For subsequent releases, copy the verified file to `test/api/latest.json`.
   Keep `1.0.0.json` unchanged.
3. Set `latest` to the recorded version, run `npm test` and review the
   snapshot and manifest together. Previous snapshots remain in the Git
   history of the baseline updates. Resolve incompatibilities before advancing.
