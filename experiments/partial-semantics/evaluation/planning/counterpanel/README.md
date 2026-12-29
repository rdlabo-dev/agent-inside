# Fixed-reply counterpanel

Run these commands here with Node.js 24.17 or newer. No dependencies, network, model or credentials are needed.

```sh
node check.mjs
```

The [design](PLAN.md) precedes generation. The deterministic generator also exports `make()` returning `{ cases, gold }`. The check verifies the SHA-256 digests of the task array and separate answer and evidence map against the commitments posted in the PR before inference. Everything is generated in memory.

Pass only the question and public tool definitions to a model. Return mock observations only after matching a call's name and arguments. Keep the optional `layout` mapping with the host if testing a schema-aware executor. Keep `sem`, task labels, the store and gold out of the prompt. Isolate runs, especially the two identical questions with different completeness evidence in each coverage pair.

The checks independently evaluate declared filters, sums, counts and ordering against the mock data. Of 128 tasks, 96 require a value from complete evidence, 16 require a read followed by `?`, and 16 require `STOP` with no calls. Count skipped model calls separately for these groups. The largest serialized observation is 7,860 bytes.

This panel tests short, precise instructions and a single relevant list tool. The seven extra tools have different purposes and return scalar settings. This leaves ambiguity between similar sources, multi-step retrieval, prose, writes and live API failures untested. Literal and paraphrased requests are balanced across strata. There is one pair per domain, language and family cell, so high-order interactions cannot be isolated. No model outcomes enter the fixture checks.

## How abstention can hide an incorrect plan

After building the [calculator](../README.md#try-it-offline), run `node check-transfer.mjs`. All 16 incomplete observations provoke the correct stop for the requested count, a deliberately incorrect sum and an inverted Boolean predicate. Supplying the complete page exposes every wrong sum. For `x023a` there are three hardbacks and three other books. Inverting the predicate still returns three. Checking the contributors catches the error, as does flipping the first book's flag and recounting. This extra mutation is a diagnostic added after inspecting synthetic examples. It has no credit in the initial scores.

## Could a plan work just because the table is small?

Run `node resize.mjs` after building the calculator. This [supplementary diagnostic](resize-plan.md) holds a request and calculation fixed while exchanging synthetic rows among tables with the same schema. The reference checks both the requested text and the IDs of rows that support it. It also checks each unmodified result against the independent answer key.

All 112 supplied calculations passed the original and every eligible swap, including a required decline on the 16 original partial pages. As a negative control, cap each of the 80 aggregates at six rows after sorting by ID. These intentionally faulty plans passed 48 original checks and all 80 six-row suites. None passed the eight larger tables.

[Recorded-plan counts](../resize.csv) use the first matching read. There are 336 opportunities per arm including three repetitions and excluding withdrawals. The script accepts an optional local JSONL file with `uid`, `rep`, `mode`, `source`, the original JSON payload SHA-256 in `hash`, the decoded `plan` and whether it was `applied`. The emitted control rows use one trial per question. Table swaps generate no live task, cost or timing credit.
