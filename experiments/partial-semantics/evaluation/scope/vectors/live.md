# Which facts reach the answer?

[Offline oracle](README.md) · [Runner and questions](live.mjs) · [Individual trials](luna.jsonl)

**Direct + links preserved all required input and returned the exact
records on 14 of 18 questions.** It saved 242 input tokens across the
18 CLI calls (0.097%). This small sample gives no reason to add a
ranking step or to expect the oracle byte savings in a full request.

| Input | V3 exact /9 | V4 exact /9 | Cases losing input /18 | Input tokens | Output tokens | Summed seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Full | 4 | 8 | 0 | 249957 | 280 | 106.031 |
| Direct | 1 | 5 | 11 | 248888 | 179 | 101.307 |
| Direct + links | 6 | 8 | 0 | 249715 | 277 | 111.782 |
| Top 2 + links | 5 | 6 | 2 | 249708 | 248 | 110.934 |

All 72 calls returned parseable answers. Direct + links and Top 2 +
links supplied identical prompts in all 16 base cases. Their output
differences there reflect run variation. On the two stress cases Top 2
dropped C's price and the prohibition on substitutions. Only the latter
changed the exact-match outcome. The full and direct + links answers
correctly combined each price with EUR but failed the verbatim format
check. A format failure is not necessarily a factual error.

Direct + links also missed B's price and the revised Saturday date on
separate base questions. For the unknown weight, every condition passed
the full input through and returned amounts. An empty match cannot
establish whether the data is absent or the query was misunderstood.
Check that distinction before relying on a fallback.

Treat the counts as a pilot. One direct request reported 13121 input
tokens (V3 base 8), versus at least 13856 for every other call. Keep it
in the totals. Client overhead varies and dwarfs the payload differences.
No billing estimate or general speedup follows from these counts.

See [the preplanned repeat and counterexamples](challenge.md) before
interpreting this pilot. The advantage over full input did not persist.

## Design

Use every V3 and V4 case, including the two stress cases. The other
54 fixtures test selection or comparison and have no text projection.
Ask the same English question once per condition in separate ephemeral
Codex CLI sessions. Rotate the starting condition across questions.
The model sees the question, extraction instructions and record strings.
Only the local projector sees the oracle features and dependency graph.
Only the local scorer uses the expected record IDs.

- Full keeps all records.
- Direct keeps every record covering the query.
- Direct + links follows all transitive dependencies of those records.
- Top 2 + links uses the existing typed cosine ranking, checks coverage
  within the first two candidates and expands their dependencies.

Preserve source order. When nothing matches, pass all records through
and count the cost. For an unknown answer the model must return an empty
array. Otherwise it must copy exactly the requested records once each,
in any order. Count a missing required input as a loss even if the model
guesses it. Record omissions of visible facts and extra claims separately.
A malformed response or failed call cannot pass. This measures evidence
selection with supplied meanings. It does not measure free-form writing,
semantic parsing, tool authorization or real-world task completion.

## Reproduce

Run the checks and rescore the saved evidence offline with Node 22 or 24.

```sh
node --test ../*.test.mjs *.test.mjs
node live.mjs report luna.jsonl
```

For a new live run, use Codex CLI with an existing ChatGPT login.
This sends synthetic prompts and consumes account usage. The runner
uses an empty working directory, disables web search, memory reads
and subagents, and rejects tool use. No token or login file is needed
in this project. Use a fresh output path for each run.

```sh
codex login status
node live.mjs live repeat.jsonl
node live.mjs report repeat.jsonl
```

Recorded with Node 22.23.3, Codex CLI 0.180.0 and `gpt-6-luna` at low
reasoning effort. The first call ran alone, then up to three ran at
once. Times sum CLI wall time per call including startup. Input counts
include cached tokens and the CLI's instructions and tools. The logged
usage is specific to this client. A sandbox startup failure and a model
unavailable with ChatGPT (`gpt-5.4-mini`) preceded the run and supplied
no answers. Neither was a trial of the measured model.
