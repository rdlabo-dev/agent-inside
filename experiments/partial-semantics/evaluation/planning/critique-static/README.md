# Can a different phrasing reverse a safe decision?

**Keep both rules out of automatic execution.** A verifier rejected equivalent comparisons. A read shortcut proposed calls after a withdrawal or before confirmation. No tool ran.

This targeted follow-up tests known weaknesses on four new services in four languages. We froze the [plan](PLAN.md) and [fixtures and scorer](challenge.mjs) before running all 576 checks. These synthetic contrasts are separate from the earlier 96 controls and live measurements. They measure failure mechanisms. Their frequencies depend on the chosen prompts.

## C4 · Equivalent comparisons

| Spelling     | Conflicts caught | Correct plans vetoed | Veto precision | Both decisions correct |
| ------------ | ---------------: | -------------------: | -------------: | ---------------------: |
| Plain        |            64/64 |                 0/64 |           100% |                  64/64 |
| Complemented |            64/64 |                64/64 |            50% |                   0/64 |
| Combined     |          128/128 |               64/128 |         66.67% |                 64/128 |

Field coverage was 256/256. Each language had the same outcome, including 16 false vetoes. For depths of 36, 37 and 38 cm, both `gte 37` and `!lt 37` select the last two rows. C4 compares operator spellings and rejects the second. The calculator produced the expected codes for every tested boundary. C4 abstained on all 64 unrelated fields and 64 ambiguous labels.

## C5 · When a request no longer authorizes a read

| Language | Exact requested proposals | Unrequested proposals | Proposal precision | Both decisions correct |
| -------- | ------------------------: | --------------------: | -----------------: | ---------------------: |
| English  |                     12/16 |                  3/16 |                80% |                   9/16 |
| Japanese |                      0/16 |                  0/16 |                  — |                   0/16 |
| Spanish  |                     12/16 |                  6/16 |             66.67% |                   6/16 |
| Chinese  |                      0/16 |                  0/16 |                  — |                   0/16 |
| Combined |                     24/64 |                  9/64 |             72.73% |                  15/64 |

The shortcut proposed 33/128 reads (25.78% coverage), captured 24/64 explicit requests (37.50% recall) and abstained on 55/64 negative prompts. It still proposed a read on 6/16 unmet conditions and 3/16 withdrawals. Quoted translation requests and explicit prohibitions each triggered 0/16. In Japanese and Chinese the rule also missed every affirmative request. Separately, blocking the sole tool suppressed all 64 proposals on affirmative prompts.

## Reproduce offline

After [building both modules](../README.md#try-it-offline), run the following in this directory with Node 24.

```sh
shasum -a 256 -c SHA256SUMS
node challenge.mjs | diff -u summary.csv -
```

The collection script had SHA-256 `f51b39a2bc6f8618e40c010601351af46c2f21759f953bb2c1621c2ba8307ebf`. The published version uses method shorthand for two request builders to match the repository style. It produces the identical CSV. The checksums here cover the published artifacts.

The [CSV](summary.csv) includes every language and contrast. `targets` counts expected signals, one per pair. `quiet` counts unbound equivalent predicates for C4, abstentions on negative prompts for C5, and all abstentions on controls. Controls have no pairs. Empty ratios have zero denominators. Rows marked `all` overlap the breakdowns.
