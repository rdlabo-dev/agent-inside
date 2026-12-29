# Reading the paired reports

Call `report(rows, directory)` from [stats.mjs](stats.mjs) on scored trials. Run
`node --test stats.test.mjs` locally without credentials. The report never reads
model output files directly. The panel grader owns success, hold, expected hold
and unsupported-claim flags. Each model, split and panel is analyzed separately.

- **arms.csv** shows all observed trials, distinct cases and structures. Success
  includes correct holds. Wrong answers count unsuccessful non-holds, including
  malformed replies and failed evidence checks. Excessive holds are holds on
  answerable questions. A hold that fails a required evidence check can fail
  without being excessive. Unsupported claims can overlap failures.
- **breakdown.csv** gives the same measurements separately by language, domain,
  task and problem structure. Each breakdown reuses the same underlying trials.
- **metrics.csv** gives counts of measurements, sums and arithmetic means for
  additional numeric or Boolean outcomes. A flag's sum counts events and its
  mean gives the fraction among observed flags. Compute conditional rates using
  the matching eligible population, for example successful holds among cases
  requiring a hold. Missing values do not count as zero.
- **paired.csv** matches each arm to its designated control by case and repetition.
  Duplicate trials or inconsistent pair metadata stop the report. Missing counts
  describe unmatched observed rows before any token filter. Rows absent on both
  sides, arms never observed and rows filtered out upstream cannot appear in
  these counts. Check the planned sample size separately. A contrast constructed
  from complete pairs by design will show zero missing rows even during a partial
  run. Never extrapolate a partial comparison to the full sample.

Token costs include failures. Tokens per success divide total input plus output
by successes. A zero denominator or unavailable counter leaves the cell blank.
Cached and reasoning tokens are components of usage. Call, turn and local-time
columns are sums. Times are milliseconds. The median averages the middle two
for even sample sizes and p95 uses the nearest rank.

## Direction and uncertainty

Each difference is arm minus control. `gain` counts failures that became successes,
`loss` the reverse. `newUnsupported` counts newly unsupported assertions by trial.
`changedPct` compares trimmed answer strings when both are available. A change
can reflect harmless wording or sampling variation. `pp` is the difference in
success percentage points on matched trials, token deltas compare sums, and
`ms50Delta` and `ms95Delta` compare elapsed-time quantiles. The primary comparison
uses all matched pairs. For graph panels the secondary subset requires input
tokens within 5% of control on that trial. It can select easier or shorter cases.

Following the [protocol](protocol.md), average each paired difference over
repetitions of a case, then over cases within its structure. Give each structure
equal weight. `clusterPP`, `clusterTokens` and `clusterMs` estimate success-point,
total-token and elapsed-time changes per task under this weighting. These can
differ from trial-weighted estimates. Resample whole structures with replacement
4,000 times with seed 606. Lo and Hi are the nearest-rank 2.5th and 97.5th
percentiles. With fewer than two structures the bounds remain blank. A small
number of structures can give unstable or degenerate intervals. The intervals
are descriptive and unadjusted for multiple comparisons. Use held-out
confirmation before making adoption claims.
