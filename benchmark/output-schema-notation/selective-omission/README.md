# Does keeping the most output hints keep the right ones?

**Compare other omission orders offline before spending model quota on D1.** Largest-first omission fits the existing runtime and preserves entire schemas for many tools. The number preserved is a poor proxy for preserving a useful distinction. A complex report can be exactly the tool a person needs. No model ran in this study. The patches are experimental and no app or developer workflow changes.

## What survives?

Both SDKs ran the same 27 intentionally large 52–53 tool catalogs from [size fallback](../size-fallback/). No extra padding was needed. A dropped all output hints. Three tasks needed only a previous observation. We score their tool catalogs but exclude them from required and distractor denominators.

| First request                       | A either SDK | D1 TypeScript |   D1 Python |
| ----------------------------------- | -----------: | ------------: | ----------: |
| All hints kept                      |      0/1,412 |   1,385/1,412 | 1,361/1,412 |
| First required                      |         0/24 |         24/24 |       24/24 |
| Required kept and rescued           |         0/33 |         33/33 |       33/33 |
| All required / any required         |    0/24 each |    24/24 each |  24/24 each |
| Both distinguishing hints           |         0/20 |         20/20 |       20/20 |
| Distractors omitted on scored tasks |  1,223/1,223 |      24/1,223 |    45/1,223 |
| Size stops                          |         0/27 |          0/27 |        0/27 |

**Every required hint was in the smallest quarter.** At their original sizes all 200 questions from #633 (including 60 from #632) kept all 865 hints with either policy. We then padded each TypeScript request to one byte over the limit and reused the same fixtures in Python. A lost all hints, and D1 in both SDKs kept 665/865. Only 92/194 first choices, 118/248 required hints, 64/194 complete sets, 102/194 nonempty sets and 15/135 distinguishing pairs survived. Required hints were omitted 52.42% of the time versus 11.25% for distractors, a **41.17 percentage point gap**. In the separate padded similarity panel only 32/80 targets and 0/32 pairs survived. These are artificial pressure tests.

In a 32-tool control, targets at 0.25× and 0.5× mean hint bytes survived 56/56 times. Targets at 2×, 4× and 8× survived 0/84 times. With ties the first tool survived 0/7 and the last 7/7. Randomly removing the same count would retain a 4× target about 84% of the time, but some random subsets would still overflow in 20/28 cases. [Ranks and controls](results/omission-bias.csv) · [Counts by denominator](results/summary.csv) · [Per request](results/hint-retention.csv)

## Does this work for unions?

All 258 τ-bench definitions survived unchanged in fresh catalogs. At artificial TypeScript excesses of 1, 1,024, 4,096 and 8,192 bytes D1 kept 240, 240, 234 and 222 respectively in both SDKs. A kept zero. Each retained success/error union was checked against its full JSON object. At one byte, 16,254/16,524 distinct reference action hints survived, including 11,112/11,250 first actions, 10,980/11,250 complete paths and 6,462/6,630 predecessor occurrences. The paths repeat across six languages. A predecessor is only a proxy for information needed later.

The earlier Current pilot lost hints on 5/30 tool-bearing requests. A local English retail reconstruction reproduced four omissions. In each D1 kept 15/16, dropping only `return_delivered_order_items`. The recorded next lookup where present remained described. One reconstructed request reached only 65,470 bytes after dropping reads. We cannot establish how many original requests would be rescued. [Reference coverage](results/tau-coverage.csv) · [Fixed traces](results/multi-turn.csv)

## Cost and decision

| Local metric                        |                 A |                D1 |          Change |
| ----------------------------------- | ----------------: | ----------------: | --------------: |
| TypeScript lines in two files       |             1,606 |             1,634 |             +28 |
| Python lines in two files           |             1,199 |             1,234 |             +35 |
| Minified JS / gzip, bytes           | 255,289 / 165,063 | 255,807 / 165,257 |     +518 / +194 |
| Consumer agent bundle / gzip, bytes | 240,820 / 157,743 | 241,334 / 157,941 |     +514 / +198 |
| npm archive / wheel, bytes          | 321,527 / 478,737 | 321,832 / 479,085 |     +305 / +348 |
| Optimized Wasm / gzip, bytes        | 346,922 / 130,868 |              same |               0 |
| Python native, bytes                |           904,912 |              same |               0 |
| TS 32 tools p50 / p95, ms           |     0.282 / 0.326 |     0.282 / 0.314 | <0.001 / −0.012 |
| Python 32 tools p50 / p95, ms       |     0.554 / 0.635 |     0.554 / 0.636 | <0.001 / +0.001 |
| TS 1 KiB over p50 / p95, ms         |     1.055 / 1.213 |     1.485 / 1.729 | +0.430 / +0.516 |
| Python 1 KiB over p50 / p95, ms     |     0.920 / 1.116 |     1.482 / 1.692 | +0.563 / +0.576 |

No Rust, binding, dependency or public API changes. The previous B/C prototypes added 6,666 Wasm bytes and 5,097/5,099 npm bytes. D1 avoids a renderer but maintains two ordering implementations. It changes neither ordinary requests nor the priority of dropping previous reads. No A admission became a D1 stop. On 84 historical synthetic cases TypeScript retained 1,148/3,036 hints with A and 1,928 with D1. Both stopped 10/26 padded boundary cases.

On the large catalogs mean estimated TypeScript request tokens (o200k_base) were A 3,707, D1 14,765, full after read omission 14,988, and earlier B/C 8,203/8,220. The second tokenizer (cl100k_base) gave 3,700 and 14,663 for A and D1. Of 298,549 added o200k tokens, about 1,952 were attributable to required tools. This costs **9,047 extra tokens per rescued required hint** including other tools. Across 178 fixed main steps, 8,817/9,082 retained hints described tools never executed on that trace. Uncalled tools can still inform selection. No usage, billing, accuracy, retries saved or cache effects can be inferred.

The useful window is a catalog that exceeds the local limit after earlier omissions and still fits without a few hints. Frequency in real apps is unknown. Before a live trial, compare a different ordering and a bounded hint budget on held-out catalogs with large targets and confusing alternatives. Neither can use answer labels at runtime. Require evidence of better target and pair coverage at a lower token cost. Keep the shipping policy unchanged.

[Methods and reproduction](methods.md) · [Sizes](results/package-size.csv) · [Timing](results/performance.csv) · [Token estimates](results/token-estimates.csv) · [SDK parity](results/sdk-parity.csv)
