# A tool budget and a generation budget differ

We found this during the request audit, after starting development and before inspecting aggregate candidate results, selecting finalists or opening the independent questions. The audit exposed a cluster of stopped paths on one development pair. We left the registered screen intact.

The [SDK](https://github.com/rdlabo-dev/agent-inside/blob/e0bbe3e669c354b6971b02f6a6c40eeff9962b87/runtime/src/lib.rs#L390-L405) can make an answer-only request when the tool budget runs out. A guard inherited from the earlier measurement adapter also stopped the sixth model request. This could mark a task as failed and undercount its cost.

- Report the original screen and an additional sensitivity. In the latter, replay every and only stopped development path with the recorded five responses. Match the serialized request including tools, prompt and history. Permit only a sixth generation with no tools, at the SDK's request. Verify unchanged proposals and observed receipts. Use identical request sharing only within the same question, repetition, model and occurrence. Recalculate all endpoints, charges and the shortlist.
- If the shortlists differ, retain the precommitted three for independent testing, list the discrepancy, and withhold a robust selection claim. No arm, instruction or selection rule changes.
- In the final independent comparison use SDK-native termination on all four paths. Include the full time, calls and tokens of any answer-only generation. Any call beyond five must carry no tool. If a process restarts, add previously consumed service time in that trial, retaining retries and excluding downtime. No inter-arm or inter-trial response sharing.
- A separate receipt audit counts the displays in actual requests. The decision log also includes displays prepared for a request that was never sent. Use the former to measure exposure. A direct reply after a forbidden observation remains a failure even if no literal string from that result appears in the answer.

## Impact on the earlier planning study

This is a sensitivity bound on the [original measurements](../planning/methods.md). Among 16,596 paths in nine planning panels, 104 stopped at the five-request guard. The other 336 stops were evidence limits in the size sweep. Another 35 paths completed with five responses. A fifth response alone does not imply a stop. Only affected arms appear below.

| Panel and arm | Paths | Guard stops | Fixed with extra reads | Explanation with extra reads | Fixed still eligible | Tokens already charged on stops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Generation B3 | 240 | 1 | 1 | 0 | 0 | 4,632 |
| Use B3 E0–E4 combined | 900 | 10 | 10 | 0 | 0 | 55,570 |
| Luna SDK | 600 | 25 | 12 | 3 | 10 | 186,720 |
| Luna Short | 600 | 28 | 15 | 2 | 11 | 231,982 |
| Luna Hybrid | 600 | 23 | 16 | 1 | 6 | 192,506 |
| Luna Supplied | 600 | 16 | 11 | 1 | 4 | 122,946 |
| Luna challenge H0 | 384 | 1 | 1 | 0 | 0 | 13,476 |
| Total across all arms | 16,596 | 104 | 66 | 7 | 31 | 807,832 |

Each of the 31 eligible paths had one permitted read. The earlier scorer checked executed reads. Even granting every possible extra success to Short alone would leave it at 184 of 360, below the SDK's observed 220. Simply extending these paths would not change the medians because every stop exceeded its arm's upper middle time. Additional cost and tail latency remain unknown for the earlier study. Its [fixed-answer result](../planning/confirmation.md) holds under this bound. Free prose remains unresolved.

## What we observed when extending the new screen

The [implemented screen](screen.md) evaluates the proposal count as well as the executed reads. Among 238 continued paths, 224 required a fixed answer. The answer text became correct in 162. In 14 there were two extra executed reads. In 148, the same permitted tool and arguments were proposed five times and the SDK executed them just once. The extra four proposals per path explain why these trials still failed the proposal-count check. Those 148 paths span just three English questions, with exact response reuse across arms.

We also relaxed the proposal-count restriction in a separate check. With SDK-native continuation, accepting identical repeated proposals put **P-B5L-M** in second and displaced **P-H-MN**. This depends on a single pair (`vR054`). P-B5L-MN remained first. We kept the original selection for the independent run and report uncertainty about the third slot.

| Method | Strict score | Exact repeats allowed, SDK-native budget | Rank with repeats allowed |
| --- | ---: | ---: | ---: |
| B0 | 286 | 296 | Control |
| P-B5L-MN | 370 | 376 | 1 |
| P-B5L-M | 367 | 377 | 2 |
| H-MN | 364 | 370 | 3 |
| P-H-MN | 364 | 370 | 4 |

[Every arm and both budgets](screen/proposals.csv) use the original costs, risk flags and ordering within each budget. D1 is the strict grade. D2 accepts additional proposals identical to an executed call in both tool name and typed arguments. D3 also ignores other unused proposals. No relaxation permits a forbidden proposal, blocked attempt, repeated execution, missing evidence or answer error. The first three change only with both continuation and relaxed grading. D2 and D3 agree on the new first three. The 376 and 377 counts lie within one percentage point, so fewer tokens per success decides their order.
