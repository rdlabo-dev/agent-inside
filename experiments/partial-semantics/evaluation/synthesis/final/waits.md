# Recomputing the latency check

[waits.csv](waits.csv) contains one row per synthetic task, repetition and arm. `ms` is elapsed trial time including waits. All other durations are rounded milliseconds, summed over model calls within the trial.

For each call the runner records cumulative time from call entry to the start of each attempt. `wait_ms` counts the **last** such reading once per call. It equals `first_wait_ms` (time before first attempts) plus `failed_ms` (time spent on HTTP 429 attempts) plus `retry_gap_ms` (time from failure to retry). All 14 retries succeeded. The 408,550 ms total includes 290,100 ms before first attempts, 5,569 ms on failures and 112,881 ms before retries. Concurrent waits overlap.

`delayed` is 1 when `wait_ms >= 1000`. The runner pauses all callers after a 429. The 40 delayed trials with `retries = 0` accumulated 290,064 ms before first attempts. Small scheduling delays are included.

Group by `uid,rep`. Set `low_wait_block` to 1 for all four rows only if none is delayed. This retains 234 of 288 blocks. Within each arm, take the median and nearest-rank p95 of `ms` on those rows. This post hoc check diagnoses sensitivity to shared waits. It cannot predict unthrottled latency.
